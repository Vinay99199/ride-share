import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import RevokedToken from "../models/RevokedToken.js";
import RefreshSession from "../models/RefreshSession.js";

export const hashToken = (token) =>
  createHash("sha256").update(token).digest("hex");

export const hashRefreshToken = (
  token,
  secret = process.env.REFRESH_TOKEN_SECRET
) => {
  if (!secret) throw new Error("REFRESH_TOKEN_SECRET is required");
  return createHmac("sha256", secret).update(token).digest("hex");
};

export const durationToMs = (value) => {
  if (typeof value !== "string") throw new Error("Invalid token duration");
  const match = value.trim().match(/^(\d+)\s*(s|m|h|d)$/i);
  if (!match) throw new Error("Token duration must use s, m, h, or d units");
  const amount = Number(match[1]);
  const multiplier = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[
    match[2].toLowerCase()
  ];
  const milliseconds = amount * multiplier;
  if (!Number.isSafeInteger(milliseconds) || milliseconds <= 0) {
    throw new Error("Token duration must be a positive safe integer");
  }
  return milliseconds;
};

export const refreshTokenCookieName = "avonex_refresh";

export const getRefreshCookieOptions = (env = process.env) => {
  const sameSite = (env.REFRESH_COOKIE_SAME_SITE ||
    (env.NODE_ENV === "production" ? "none" : "lax")).toLowerCase();
  const secure =
    env.NODE_ENV === "production" || env.REFRESH_COOKIE_SECURE === "true";
  if (!["strict", "lax", "none"].includes(sameSite)) {
    throw new Error("REFRESH_COOKIE_SAME_SITE must be strict, lax, or none");
  }
  if (sameSite === "none" && !secure) {
    throw new Error("SameSite=None refresh cookies require HTTPS");
  }
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: "/api/auth",
    ...(env.REFRESH_COOKIE_DOMAIN ? { domain: env.REFRESH_COOKIE_DOMAIN } : {}),
  };
};

export const setRefreshTokenCookie = (res, token, maxAge, env = process.env) =>
  res.cookie(refreshTokenCookieName, token, {
    ...getRefreshCookieOptions(env),
    maxAge,
  });

export const clearRefreshTokenCookie = (res, env = process.env) =>
  res.clearCookie(refreshTokenCookieName, getRefreshCookieOptions(env));

export const createSessionService = ({
  RevokedTokenModel = RevokedToken,
  RefreshSessionModel = RefreshSession,
  now = () => new Date(),
  secret = () => process.env.REFRESH_TOKEN_SECRET,
  tokenGenerator = () => randomBytes(64).toString("base64url"),
  familyGenerator = randomUUID,
} = {}) => {
  const refreshHash = (token) =>
    hashRefreshToken(token, typeof secret === "function" ? secret() : secret);

  return {
    isRevoked: async (token) => {
      const revoked = await RevokedTokenModel.findOne({
        tokenHash: hashToken(token),
        expiresAt: { $gt: now() },
      });
      return Boolean(revoked);
    },

    revoke: async (token, expiresAt) => {
      if (!(expiresAt instanceof Date) || expiresAt <= now()) {
        throw new Error("A future token expiry is required for revocation");
      }

      const tokenHash = hashToken(token);
      try {
        await RevokedTokenModel.updateOne(
          { tokenHash },
          { $setOnInsert: { tokenHash, expiresAt } },
          { upsert: true }
        );
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    },

    issueRefreshToken: async ({
      userId,
      authVersion,
      expiresAt,
      mfaVerified = false,
    }) => {
      const token = tokenGenerator();
      const tokenHash = refreshHash(token);
      await RefreshSessionModel.create({
        user: userId,
        tokenHash,
        familyId: familyGenerator(),
        authVersion,
        mfaVerified: mfaVerified === true,
        expiresAt,
      });
      return { token, tokenHash, expiresAt, mfaVerified: mfaVerified === true };
    },

    getRefreshSession: async (token) => {
      const tokenHash = refreshHash(token);
      return RefreshSessionModel.findOne({ tokenHash }).select(
        "+tokenHash"
      );
    },

    rotateRefreshToken: async (token, expiresAt) => {
      const tokenHash = refreshHash(token);
      const existing = await RefreshSessionModel.findOne({ tokenHash }).select(
        "+tokenHash"
      );
      if (!existing) return { status: "invalid" };
      if (existing.revokedAt) {
        await RefreshSessionModel.updateMany(
          { familyId: existing.familyId, revokedAt: null },
          { $set: { revokedAt: now() } }
        );
        return { status: "reuse" };
      }
      if (existing.expiresAt <= now()) {
        await RefreshSessionModel.updateOne(
          { _id: existing._id, revokedAt: null },
          { $set: { revokedAt: now() } }
        );
        return { status: "expired" };
      }

      const nextToken = tokenGenerator();
      const nextHash = refreshHash(nextToken);
      await RefreshSessionModel.create({
        user: existing.user,
        tokenHash: nextHash,
        familyId: existing.familyId,
        authVersion: existing.authVersion,
        mfaVerified: existing.mfaVerified === true,
        expiresAt,
      });

      const rotatedAt = now();
      const claimed = await RefreshSessionModel.findOneAndUpdate(
        {
          _id: existing._id,
          revokedAt: null,
          expiresAt: { $gt: rotatedAt },
        },
        { $set: { revokedAt: rotatedAt, replacedByHash: nextHash } },
        { returnDocument: "after" }
      );
      if (!claimed) {
        await RefreshSessionModel.updateMany(
          { familyId: existing.familyId, revokedAt: null },
          { $set: { revokedAt: now() } }
        );
        return { status: "reuse" };
      }

      return {
        status: "rotated",
        userId: claimed.user,
        authVersion: claimed.authVersion,
        familyId: claimed.familyId,
        mfaVerified: claimed.mfaVerified === true,
        token: nextToken,
        expiresAt,
      };
    },

    revokeRefreshToken: async (token) => {
      if (!token) return;
      await RefreshSessionModel.updateOne(
        { tokenHash: refreshHash(token), revokedAt: null },
        { $set: { revokedAt: now() } }
      );
    },

    revokeRefreshFamily: async (familyId) => {
      await RefreshSessionModel.updateMany(
        { familyId, revokedAt: null },
        { $set: { revokedAt: now() } }
      );
    },

    revokeAllRefreshTokens: async (userId) => {
      await RefreshSessionModel.updateMany(
        { user: userId, revokedAt: null },
        { $set: { revokedAt: now() } }
      );
    },
  };
};

const sessionService = createSessionService();

export default sessionService;
