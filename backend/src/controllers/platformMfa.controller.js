import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import sessionService, {
  durationToMs,
  setRefreshTokenCookie,
} from "../services/session.service.js";
import {
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  totpUri,
  verifyTotp,
} from "../services/platformMfa.service.js";
import generateToken from "../utils/generateToken.js";
import notificationService from "../services/notification.service.js";

const isExactBody = (body, fields) =>
  body &&
  typeof body === "object" &&
  !Array.isArray(body) &&
  Object.keys(body).length === fields.length &&
  fields.every((field) => Object.hasOwn(body, field));

const refreshTtl = () => durationToMs(process.env.REFRESH_TOKEN_TTL || "30d");

export const createPlatformMfaControllers = ({
  UserModel = User,
  bcryptLibrary = bcrypt,
  sessions = sessionService,
  tokenGenerator = generateToken,
  setRefreshCookie = setRefreshTokenCookie,
  jwtLibrary = jwt,
  encryptionKey = () => process.env.MFA_ENCRYPTION_KEY,
  now = () => new Date(),
  logger = console,
  notifications = { notifyAfterCommit: async () => {} },
} = {}) => {
  const setup = async (req, res) => {
    try {
      const secret = generateTotpSecret();
      const encrypted = encryptMfaSecret(secret, encryptionKey());
      const updated = await UserModel.updateOne(
        {
          _id: req.user._id,
          role: "superAdmin",
          mfaEnabled: { $ne: true },
        },
        { $set: { mfaPendingSecretEncrypted: encrypted } }
      );
      if (!updated.modifiedCount) {
        return res.status(409).json({
          success: false,
          message: "Two-factor authentication is already enabled",
        });
      }
      return res.status(200).json({
        success: true,
        secret,
        authenticatorUri: totpUri({ secret, email: req.user.email }),
      });
    } catch (error) {
      logger.error("Platform MFA setup failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(503).json({
        success: false,
        message: "Two-factor setup is unavailable. Check the platform MFA encryption configuration.",
      });
    }
  };

  const enable = async (req, res) => {
    if (!isExactBody(req.body, ["code"]) || typeof req.body.code !== "string") {
      return res.status(400).json({ success: false, message: "A six-digit authenticator code is required" });
    }
    try {
      const user = await UserModel.findById(req.user._id).select(
        "+mfaPendingSecretEncrypted +mfaLastUsedStep"
      );
      if (!user?.mfaPendingSecretEncrypted) {
        return res.status(400).json({ success: false, message: "Start two-factor setup before enabling it" });
      }
      const secret = decryptMfaSecret(
        user.mfaPendingSecretEncrypted,
        encryptionKey()
      );
      const step = verifyTotp(
        secret,
        req.body.code,
        now().getTime(),
        user.mfaLastUsedStep ?? -1
      );
      if (step === null) {
        return res.status(400).json({ success: false, message: "Invalid or expired authenticator code" });
      }

      const recoveryCodes = generateRecoveryCodes();
      const updated = await UserModel.updateOne(
        {
          _id: user._id,
          role: "superAdmin",
          mfaEnabled: { $ne: true },
        },
        {
          $set: {
            mfaEnabled: true,
            mfaSecretEncrypted: user.mfaPendingSecretEncrypted,
            mfaRecoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
            mfaLastUsedStep: step,
          },
          $unset: { mfaPendingSecretEncrypted: 1 },
        }
      );
      if (!updated.modifiedCount) {
        return res.status(409).json({ success: false, message: "Two-factor authentication is already enabled" });
      }
      await notifications.notifyAfterCommit([{
        recipient: user._id,
        type: "account_security",
        title: "Two-factor authentication enabled",
        message: "An authenticator app is now enabled for your AVONEX account.",
        eventKey: `account-security:${user._id}:mfa-enabled:${step}`,
      }]);
      return res.status(200).json({
        success: true,
        message: "Two-factor authentication enabled",
        recoveryCodes,
      });
    } catch (error) {
      logger.error("Platform MFA enable failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(503).json({
        success: false,
        message: "Unable to enable two-factor authentication right now",
      });
    }
  };

  const disable = async (req, res) => {
    if (
      !isExactBody(req.body, ["currentPassword", "code"]) ||
      typeof req.body.currentPassword !== "string" ||
      typeof req.body.code !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Current password and authenticator code are required",
      });
    }
    try {
      const user = await UserModel.findById(req.user._id).select(
        "+password +mfaSecretEncrypted +mfaRecoveryCodeHashes +mfaLastUsedStep"
      );
      if (!user?.mfaEnabled || !user.mfaSecretEncrypted) {
        return res.status(400).json({ success: false, message: "Two-factor authentication is not enabled" });
      }
      if (!(await bcryptLibrary.compare(req.body.currentPassword, user.password))) {
        return res.status(401).json({ success: false, message: "Current password is incorrect" });
      }
      let updated;
      let securityEventId;
      if (/^\d{6}$/.test(req.body.code)) {
        const secret = decryptMfaSecret(user.mfaSecretEncrypted, encryptionKey());
        const step = verifyTotp(
          secret,
          req.body.code,
          now().getTime(),
          user.mfaLastUsedStep ?? -1
        );
        if (step === null) {
          return res.status(401).json({ success: false, message: "Invalid or expired authenticator code" });
        }
        securityEventId = `totp-${step}`;
        updated = await UserModel.updateOne(
          {
            _id: user._id,
            role: "superAdmin",
            mfaEnabled: true,
            mfaLastUsedStep: { $lt: step },
          },
          {
            $set: { mfaEnabled: false, mfaLastUsedStep: step },
            $unset: {
              mfaSecretEncrypted: 1,
              mfaPendingSecretEncrypted: 1,
              mfaRecoveryCodeHashes: 1,
            },
          }
        );
      } else {
        const recoveryHash = hashRecoveryCode(req.body.code);
        securityEventId = `recovery-${now().getTime()}`;
        updated = await UserModel.updateOne(
          {
            _id: user._id,
            role: "superAdmin",
            mfaEnabled: true,
            mfaRecoveryCodeHashes: recoveryHash,
          },
          {
            $set: { mfaEnabled: false },
            $unset: {
              mfaSecretEncrypted: 1,
              mfaPendingSecretEncrypted: 1,
              mfaRecoveryCodeHashes: 1,
            },
          }
        );
      }
      if (!updated.modifiedCount) {
        return res.status(401).json({ success: false, message: "Invalid or already used authenticator code" });
      }
      await notifications.notifyAfterCommit([{
        recipient: user._id,
        type: "account_security",
        title: "Two-factor authentication disabled",
        message: "Authenticator protection was disabled for your AVONEX account.",
        eventKey: `account-security:${user._id}:mfa-disabled:${securityEventId}`,
      }]);
      return res.status(200).json({
        success: true,
        message: "Two-factor authentication disabled",
      });
    } catch (error) {
      logger.error("Platform MFA disable failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(503).json({
        success: false,
        message: "Unable to disable two-factor authentication right now",
      });
    }
  };

  const verifyLogin = async (req, res) => {
    if (
      !isExactBody(req.body, ["challengeToken", "code"]) ||
      typeof req.body.challengeToken !== "string" ||
      typeof req.body.code !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "A login challenge and authenticator code are required",
      });
    }
    try {
      const challenge = jwtLibrary.verify(
        req.body.challengeToken,
        process.env.JWT_SECRET
      );
      if (
        challenge.purpose !== "platform-owner-mfa" ||
        typeof challenge.sub !== "string" ||
        !challenge.sub ||
        !Number.isSafeInteger(challenge.authVersion) ||
        !Number.isSafeInteger(challenge.exp) ||
        challenge.exp * 1000 <= now().getTime()
      ) {
        return res.status(401).json({ success: false, message: "Invalid or expired login challenge" });
      }

      const user = await UserModel.findById(challenge.sub).select(
        "+authVersion +mfaSecretEncrypted +mfaRecoveryCodeHashes +mfaLastUsedStep"
      );
      if (
        !user ||
        user.role !== "superAdmin" ||
        user.isEmailVerified !== true ||
        user.isActive === false ||
        user.mfaEnabled !== true ||
        (user.authVersion ?? 0) !== challenge.authVersion
      ) {
        return res.status(401).json({ success: false, message: "Invalid or expired login challenge" });
      }

      let verified = false;
      if (/^\d{6}$/.test(req.body.code)) {
        const secret = decryptMfaSecret(
          user.mfaSecretEncrypted,
          encryptionKey()
        );
        const step = verifyTotp(
          secret,
          req.body.code,
          now().getTime(),
          user.mfaLastUsedStep ?? -1
        );
        if (step !== null) {
          const claimed = await UserModel.updateOne(
            {
              _id: user._id,
              role: "superAdmin",
              mfaEnabled: true,
              mfaLastUsedStep: { $lt: step },
              authVersion: challenge.authVersion,
            },
            { $set: { mfaLastUsedStep: step } }
          );
          verified = claimed.modifiedCount === 1;
        }
      } else {
        const recoveryHash = hashRecoveryCode(req.body.code);
        const claimed = await UserModel.updateOne(
          {
            _id: user._id,
            role: "superAdmin",
            mfaEnabled: true,
            mfaRecoveryCodeHashes: recoveryHash,
            authVersion: challenge.authVersion,
          },
          { $pull: { mfaRecoveryCodeHashes: recoveryHash } }
        );
        verified = claimed.modifiedCount === 1;
      }
      if (!verified) {
        return res.status(401).json({ success: false, message: "Invalid or expired authenticator code" });
      }

      const mfaVerified = true;
      const token = tokenGenerator(
        user._id.toString(),
        user.authVersion ?? 0,
        mfaVerified ? { mfaVerified: true } : {}
      );
      const maxAge = refreshTtl();
      const refresh = await sessions.issueRefreshToken({
        userId: user._id,
        authVersion: user.authVersion ?? 0,
        expiresAt: new Date(now().getTime() + maxAge),
        mfaVerified,
      });
      setRefreshCookie(res, refresh.token, maxAge);
      await notifications.notifyAfterCommit([{
        recipient: user._id,
        type: "account_security",
        title: "New login session",
        message: "A new sign-in to your AVONEX account was completed.",
        eventKey: `account-security:${user._id}:session:${refresh._id || now().getTime()}`,
      }]);
      return res.status(200).json({
        success: true,
        message: "Login successful",
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          isEmailVerified: user.isEmailVerified,
          verificationStatus: user.verificationStatus,
          organization: user.organization || null,
          organizationEmailVerified: user.organizationEmailVerified === true,
          organizationMembershipStatus: user.organizationMembershipStatus || "unlinked",
          mfaEnabled: true,
        },
      });
    } catch (error) {
      if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
        return res.status(401).json({ success: false, message: "Invalid or expired login challenge" });
      }
      logger.error("Platform MFA login failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(503).json({
        success: false,
        message: "Unable to verify two-factor authentication right now",
      });
    }
  };

  return { setup, enable, disable, verifyLogin };
};

const controllers = createPlatformMfaControllers({
  notifications: notificationService,
});
export const setupPlatformMfa = controllers.setup;
export const enablePlatformMfa = controllers.enable;
export const disablePlatformMfa = controllers.disable;
export const verifyPlatformMfaLogin = controllers.verifyLogin;
