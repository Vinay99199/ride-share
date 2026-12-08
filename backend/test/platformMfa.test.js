import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import test from "node:test";
import { createLoginUserController } from "../src/controllers/auth.controller.js";
import { createPlatformMfaControllers } from "../src/controllers/platformMfa.controller.js";
import { createAuthMiddleware } from "../src/middleware/auth.middleware.js";
import {
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotp,
} from "../src/services/platformMfa.service.js";

const key = "a".repeat(64);

const response = () => ({
  statusCode: 200,
  cookies: [],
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
});

test("TOTP secret encryption, time-window validation, and one-time recovery hashes work", () => {
  const secret = generateTotpSecret();
  const encrypted = encryptMfaSecret(secret, key);
  assert.notEqual(encrypted, secret);
  assert.equal(decryptMfaSecret(encrypted, key), secret);
  assert.throws(() => decryptMfaSecret(encrypted, "b".repeat(64)));

  const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(verifyTotp(rfcSecret, "287082", 59_000), 1);
  assert.equal(verifyTotp(rfcSecret, "287082", 59_000, 1), null);
  assert.equal(verifyTotp(rfcSecret, "000000", 59_000), null);

  const recoveryCodes = generateRecoveryCodes();
  assert.equal(recoveryCodes.length, 10);
  assert.equal(hashRecoveryCode(recoveryCodes[0]), hashRecoveryCode(recoveryCodes[0].toUpperCase()));
  assert.notEqual(hashRecoveryCode(recoveryCodes[0]), recoveryCodes[0]);
});

test("Super Admin with TOTP receives a short login challenge, not an access session", async () => {
  const user = {
    _id: { toString: () => "platform-owner-id" },
    email: "owner@example.com",
    password: "hashed-password",
    role: "superAdmin",
    isActive: true,
    isEmailVerified: true,
    mfaEnabled: true,
  };
  const login = createLoginUserController({
    requiredRole: "superAdmin",
    UserModel: { findOne: () => ({ select: async () => user }) },
    bcryptLibrary: { compare: async () => true },
    mfaChallengeGenerator: () => "short-lived-challenge",
    sessions: { issueRefreshToken: async () => assert.fail("challenge must not issue refresh") },
  });
  const res = response();
  await login({ body: { email: user.email, password: "password" } }, res);

  assert.equal(res.statusCode, 202);
  assert.deepEqual(res.body, {
    success: true,
    requiresTwoFactor: true,
    challengeToken: "short-lived-challenge",
  });
});

test("MFA challenges do not contain the access-token identity claim", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "platform-mfa-challenge-test-secret";
  process.env.JWT_SECRET = secret;
  try {
    const user = {
      _id: { toString: () => "platform-owner-id" },
      email: "owner@example.com",
      password: "hashed-password",
      role: "superAdmin",
      isActive: true,
      isEmailVerified: true,
      mfaEnabled: true,
    };
    const login = createLoginUserController({
      requiredRole: "superAdmin",
      UserModel: { findOne: () => ({ select: async () => user }) },
      bcryptLibrary: { compare: async () => true },
      sessions: { issueRefreshToken: async () => assert.fail("challenge must not issue refresh") },
    });
    const res = response();
    await login({ body: { email: user.email, password: "password" } }, res);

    const claims = jwt.verify(res.body.challengeToken, secret);
    assert.equal(claims.sub, "platform-owner-id");
    assert.equal(claims.id, undefined);
    assert.equal(claims.purpose, "platform-owner-mfa");

    const authenticate = createAuthMiddleware({
      jwtLibrary: jwt,
      secret,
      isDatabaseReady: () => true,
      logger: { error() {} },
    });
    const protectedResponse = response();
    await authenticate(
      {
        headers: {
          authorization: `Bearer ${res.body.challengeToken}`,
        },
      },
      protectedResponse,
      () => assert.fail("MFA challenge must not authorize protected APIs")
    );
    assert.equal(protectedResponse.statusCode, 401);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("valid TOTP completes platform login and issues a refresh cookie", async () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const user = {
    _id: { toString: () => "platform-owner-id" },
    name: "Platform Owner",
    email: "owner@example.com",
    phone: "+1 555 123 4567",
    role: "superAdmin",
    isActive: true,
    isEmailVerified: true,
    authVersion: 2,
    mfaEnabled: true,
    mfaSecretEncrypted: encryptMfaSecret(secret, key),
    mfaLastUsedStep: 0,
  };
  let stepClaimed = false;
  let refreshIssued = false;
  let tokenAssurance;
  let refreshAssurance;
  const controllers = createPlatformMfaControllers({
    UserModel: {
      findById: () => ({
        select: async () => user,
      }),
      updateOne: async (filter, update) => {
        assert.equal(filter.mfaLastUsedStep.$lt, 1);
        assert.equal(update.$set.mfaLastUsedStep, 1);
        stepClaimed = true;
        return { modifiedCount: 1 };
      },
    },
    sessions: {
      issueRefreshToken: async ({ userId, authVersion, mfaVerified }) => {
        assert.equal(userId.toString(), "platform-owner-id");
        assert.equal(authVersion, 2);
        refreshAssurance = mfaVerified;
        refreshIssued = true;
        return { token: "opaque-refresh" };
      },
    },
    tokenGenerator: (_id, _version, assurance) => {
      tokenAssurance = assurance;
      return "short-access-token";
    },
    setRefreshCookie: (res, token) => res.cookie("avonex_refresh", token, {}),
    jwtLibrary: {
      verify: () => ({
        sub: "platform-owner-id",
        authVersion: 2,
        purpose: "platform-owner-mfa",
        exp: 600,
      }),
    },
    encryptionKey: () => key,
    now: () => new Date(59_000),
    logger: { error() {} },
  });
  const res = response();
  await controllers.verifyLogin(
    { body: { challengeToken: "challenge", code: "287082" } },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.token, "short-access-token");
  assert.equal(res.body.user.role, "superAdmin");
  assert.equal(res.body.user.mfaEnabled, true);
  assert.equal(res.cookies[0].value, "opaque-refresh");
  assert.deepEqual(tokenAssurance, { mfaVerified: true });
  assert.equal(refreshAssurance, true);
  assert.equal(stepClaimed, true);
  assert.equal(refreshIssued, true);
});

test("enabling platform MFA sends a private security notification without exposing secrets", async () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const user = {
    _id: "platform-owner-id",
    role: "superAdmin",
    mfaPendingSecretEncrypted: encryptMfaSecret(secret, key),
    mfaLastUsedStep: 0,
  };
  const notifications = [];
  const controllers = createPlatformMfaControllers({
    UserModel: {
      findById: () => ({ select: async () => user }),
      updateOne: async () => ({ modifiedCount: 1 }),
    },
    encryptionKey: () => key,
    now: () => new Date(59_000),
    notifications: {
      notifyAfterCommit: async (entries) => notifications.push(...entries),
    },
    logger: { error() {} },
  });
  const res = response();

  await controllers.enable(
    { user: { _id: user._id }, body: { code: "287082" } },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].recipient, user._id);
  assert.equal(notifications[0].type, "account_security");
  assert.equal(notifications[0].title, "Two-factor authentication enabled");
  assert.equal(notifications[0].message.includes(secret), false);
  assert.equal(Object.hasOwn(notifications[0], "secret"), false);
});
