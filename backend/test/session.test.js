import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import test from "node:test";
import {
  createLogoutController,
  createLogoutAllController,
  createRefreshController,
} from "../src/controllers/session.controller.js";
import {
  createSessionService,
  clearRefreshTokenCookie,
  getRefreshCookieOptions,
  hashRefreshToken,
  refreshTokenCookieName,
  setRefreshTokenCookie,
} from "../src/services/session.service.js";
import generateToken from "../src/utils/generateToken.js";

const userId = "65a1234567890abcdef12345";
const secret = "refresh-token-test-secret";

const createRefreshSessionStore = ({
  waitForReads = 0,
  delaySuccessorInsert = false,
} = {}) => {
  const rows = [];
  let id = 0;
  let createCount = 0;
  let readCount = 0;
  let releaseReads;
  let releaseSuccessorInsert;
  const successorInsert = delaySuccessorInsert
    ? new Promise((resolve) => { releaseSuccessorInsert = resolve; })
    : null;
  const allReads = waitForReads
    ? new Promise((resolve) => { releaseReads = resolve; })
    : null;
  const matches = (row, filter) => {
    if (filter.tokenHash && row.tokenHash !== filter.tokenHash) return false;
    if (filter._id && row._id !== filter._id) return false;
    if (filter.familyId && row.familyId !== filter.familyId) return false;
    if (filter.user && String(row.user) !== String(filter.user)) return false;
    if (Object.hasOwn(filter, "revokedAt") && row.revokedAt !== filter.revokedAt) return false;
    if (filter.expiresAt?.$gt && row.expiresAt <= filter.expiresAt.$gt) return false;
    return true;
  };
  const apply = (row, update) => Object.assign(row, update.$set || {});
  return {
    rows,
    model: {
      create: async (record) => {
        createCount += 1;
        if (delaySuccessorInsert && createCount === 2) {
          await successorInsert;
        }
        const row = { _id: `session-${++id}`, revokedAt: null, ...record };
        rows.push(row);
        return row;
      },
      findOne: (filter) => ({
        select: async () => {
          const row = rows.find((item) => matches(item, filter));
          if (!waitForReads) return row || null;
          const snapshot = row ? { ...row } : null;
          readCount += 1;
          if (readCount === waitForReads) releaseReads();
          await allReads;
          return snapshot;
        },
      }),
      findOneAndUpdate: async (filter, update) => {
        const row = rows.find((item) => matches(item, filter));
        if (delaySuccessorInsert && createCount >= 2) releaseSuccessorInsert();
        if (!row) return null;
        apply(row, update);
        return row;
      },
      updateOne: async (filter, update) => {
        const row = rows.find((item) => matches(item, filter));
        if (row) apply(row, update);
        return { modifiedCount: row ? 1 : 0 };
      },
      updateMany: async (filter, update) => {
        const found = rows.filter((row) => matches(row, filter));
        found.forEach((row) => apply(row, update));
        if (delaySuccessorInsert && filter.familyId) releaseSuccessorInsert();
        return { modifiedCount: found.length };
      },
    },
  };
};

const response = () => ({
  statusCode: 200,
  body: null,
  cookies: [],
  clearedCookies: [],
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
  cookie(name, value, options) {
    this.cookies.push({ name, value, options });
    return this;
  },
  clearCookie(name, options) {
    this.clearedCookies.push({ name, options });
    return this;
  },
});

test("refresh tokens are high-entropy values, stored only as keyed hashes, and rotate once", async () => {
  const { model, rows } = createRefreshSessionStore();
  const tokens = ["refresh-first", "refresh-second"];
  const sessions = createSessionService({
    RefreshSessionModel: model,
    secret,
    tokenGenerator: () => tokens.shift(),
    familyGenerator: () => "family-a",
    now: () => new Date("2026-11-28T10:00:00.000Z"),
  });
  const expiresAt = new Date("2026-12-28T10:00:00.000Z");
  const issued = await sessions.issueRefreshToken({
    userId,
    authVersion: 3,
    expiresAt,
  });

  assert.equal(issued.token, "refresh-first");
  assert.equal(rows[0].tokenHash, hashRefreshToken("refresh-first", secret));
  assert.notEqual(rows[0].tokenHash, issued.token);
  assert.equal(rows[0].authVersion, 3);

  const rotated = await sessions.rotateRefreshToken("refresh-first", expiresAt);
  assert.equal(rotated.status, "rotated");
  assert.equal(rotated.token, "refresh-second");
  assert.equal(rows[0].revokedAt.toISOString(), "2026-11-28T10:00:00.000Z");
  assert.equal(rows[1].familyId, rows[0].familyId);

  const reuse = await sessions.rotateRefreshToken("refresh-first", expiresAt);
  assert.equal(reuse.status, "reuse");
  assert.ok(rows[1].revokedAt);
});

test("refresh rotation preserves a verified Platform Owner MFA assurance state", async () => {
  const { model, rows } = createRefreshSessionStore();
  const sessions = createSessionService({
    RefreshSessionModel: model,
    secret,
    tokenGenerator: (() => {
      const tokens = ["reviewer-refresh", "reviewer-refresh-next"];
      return () => tokens.shift();
    })(),
    familyGenerator: () => "reviewer-family",
  });
  const expiresAt = new Date(Date.now() + 60_000);
  await sessions.issueRefreshToken({
    userId,
    authVersion: 1,
    expiresAt,
    mfaVerified: true,
  });
  const rotated = await sessions.rotateRefreshToken("reviewer-refresh", expiresAt);

  assert.equal(rotated.status, "rotated");
  assert.equal(rotated.mfaVerified, true);
  assert.equal(rows[1].mfaVerified, true);
});

test("concurrent refresh-token reuse revokes every successor in the family", async () => {
  const { model, rows } = createRefreshSessionStore({
    waitForReads: 2,
    delaySuccessorInsert: true,
  });
  const tokens = ["refresh-first", "refresh-next-a", "refresh-next-b"];
  const sessions = createSessionService({
    RefreshSessionModel: model,
    secret,
    tokenGenerator: () => tokens.shift(),
    familyGenerator: () => "concurrent-family",
  });
  const expiresAt = new Date(Date.now() + 60_000);
  await sessions.issueRefreshToken({
    userId,
    authVersion: 1,
    expiresAt,
  });

  const rotations = await Promise.all([
    sessions.rotateRefreshToken("refresh-first", expiresAt),
    sessions.rotateRefreshToken("refresh-first", expiresAt),
  ]);

  assert.deepEqual(
    rotations.map(({ status }) => status).sort(),
    ["reuse", "rotated"]
  );
  assert.ok(rows.every((row) => row.revokedAt));
});

test("refresh rejects unknown and expired tokens", async () => {
  const { model } = createRefreshSessionStore();
  const sessions = createSessionService({
    RefreshSessionModel: model,
    secret,
    tokenGenerator: () => "expired-token",
    now: () => new Date("2026-11-28T10:00:00.000Z"),
  });
  const past = new Date("2026-11-27T10:00:00.000Z");
  await sessions.issueRefreshToken({ userId, authVersion: 0, expiresAt: past });

  assert.equal(
    (await sessions.rotateRefreshToken("unknown-token", new Date())).status,
    "invalid"
  );
  assert.equal(
    (await sessions.rotateRefreshToken("expired-token", new Date())).status,
    "expired"
  );
});

test("refresh controller rotates cookie and denies inactive or stale-authVersion users", async () => {
  const { model } = createRefreshSessionStore();
  const sessions = createSessionService({
    RefreshSessionModel: model,
    secret,
    tokenGenerator: (() => {
      const tokens = ["refresh-token", "new-refresh-token", "another-token"];
      return () => tokens.shift() || "fallback-token";
    })(),
    familyGenerator: () => "family-b",
  });
  await sessions.issueRefreshToken({
    userId,
    authVersion: 4,
    expiresAt: new Date(Date.now() + 60_000),
  });
  let cookieToken;
  const handler = createRefreshController({
    sessions,
    UserModel: {
      findById: () => ({
        select: async () => ({
          _id: { toString: () => userId },
          isActive: true,
          authVersion: 4,
        }),
      }),
    },
    tokenGenerator: (id, version) => `access:${id}:${version}`,
    logger: { error() {} },
  });
  const res = response();
  const originalSetCookie = res.cookie.bind(res);
  res.cookie = (name, value, options) => {
    cookieToken = value;
    return originalSetCookie(name, value, options);
  };
  await handler({ cookies: { [refreshTokenCookieName]: "refresh-token" } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.token, `access:${userId}:4`);
  assert.equal(cookieToken, "new-refresh-token");

  const staleHandler = createRefreshController({
    sessions,
    UserModel: {
      findById: () => ({
        select: async () => ({ _id: userId, isActive: true, authVersion: 5 }),
      }),
    },
    logger: { error() {} },
  });
  const staleResponse = response();
  await staleHandler(
    { cookies: { [refreshTokenCookieName]: "new-refresh-token" } },
    staleResponse
  );
  assert.equal(staleResponse.statusCode, 401);
  assert.equal(staleResponse.clearedCookies[0].name, refreshTokenCookieName);
});

test("logout revokes the current cookie; logout-all revokes every refresh session", async () => {
  const { model, rows } = createRefreshSessionStore();
  const tokens = ["refresh-first", "refresh-second"];
  const sessions = createSessionService({
    RefreshSessionModel: model,
    secret,
    tokenGenerator: () => tokens.shift() || "refresh-third",
  });
  const expiresAt = new Date(Date.now() + 60_000);
  await sessions.issueRefreshToken({ userId, authVersion: 0, expiresAt });
  const logout = createLogoutController({
    sessions,
    logger: { error() {} },
  });
  const logoutResponse = response();
  await logout(
    { cookies: { [refreshTokenCookieName]: "refresh-first" } },
    logoutResponse
  );
  assert.ok(rows[0].revokedAt);
  assert.equal(logoutResponse.statusCode, 200);
  assert.equal(logoutResponse.clearedCookies[0].name, refreshTokenCookieName);

  await sessions.issueRefreshToken({
    userId,
    authVersion: 0,
    expiresAt,
  });
  const logoutAll = createLogoutAllController({
    sessions,
    UserModel: { updateOne: async () => ({ modifiedCount: 1 }) },
    disconnectSockets: async () => {},
    logger: { error() {} },
  });
  const allResponse = response();
  await logoutAll({ user: { _id: { toString: () => userId } } }, allResponse);
  assert.ok(rows.every((row) => row.revokedAt));
  assert.equal(allResponse.statusCode, 200);
});

test("refresh cookies are HttpOnly and enforce secure cross-site settings", () => {
  const local = getRefreshCookieOptions({
    NODE_ENV: "development",
    REFRESH_COOKIE_SAME_SITE: "lax",
    REFRESH_COOKIE_SECURE: "false",
  });
  assert.equal(local.httpOnly, true);
  assert.equal(local.secure, false);
  assert.equal(local.path, "/api/auth");

  const production = getRefreshCookieOptions({
    NODE_ENV: "production",
    REFRESH_COOKIE_SAME_SITE: "none",
    REFRESH_COOKIE_SECURE: "true",
    REFRESH_COOKIE_DOMAIN: ".example.com",
  });
  assert.equal(production.secure, true);
  assert.equal(production.sameSite, "none");
  assert.equal(production.domain, ".example.com");
  assert.equal(
    getRefreshCookieOptions({
      NODE_ENV: "production",
      REFRESH_COOKIE_SAME_SITE: "lax",
      REFRESH_COOKIE_SECURE: "false",
    }).secure,
    true
  );
  assert.throws(
    () => getRefreshCookieOptions({
      NODE_ENV: "development",
      REFRESH_COOKIE_SAME_SITE: "none",
      REFRESH_COOKIE_SECURE: "false",
    }),
    /require HTTPS/
  );

  const res = response();
  setRefreshTokenCookie(res, "opaque-value", 30_000, {
    NODE_ENV: "development",
    REFRESH_COOKIE_SAME_SITE: "lax",
  });
  clearRefreshTokenCookie(res, {
    NODE_ENV: "development",
    REFRESH_COOKIE_SAME_SITE: "lax",
  });
  assert.equal(res.cookies[0].name, refreshTokenCookieName);
  assert.equal(res.cookies[0].options.httpOnly, true);
  assert.equal(res.clearedCookies[0].options.path, "/api/auth");
});

test("access tokens honor the configured 15-minute lifetime", () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousTtl = process.env.JWT_ACCESS_TOKEN_TTL;
  process.env.JWT_SECRET = "access-token-test-secret";
  process.env.JWT_ACCESS_TOKEN_TTL = "15m";
  try {
    const token = generateToken(userId, 2);
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    assert.equal(payload.exp - payload.iat, 15 * 60);
    assert.equal(payload.authVersion, 2);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    if (previousTtl === undefined) delete process.env.JWT_ACCESS_TOKEN_TTL;
    else process.env.JWT_ACCESS_TOKEN_TTL = previousTtl;
  }
});
