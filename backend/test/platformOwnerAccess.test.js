git diff --statimport assert from "node:assert/strict";
import test from "node:test";
import { createLoginUserController } from "../src/controllers/auth.controller.js";
import { bootstrapPlatformOwner } from "../scripts/bootstrapPlatformOwner.js";

const response = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const loginRequest = (handler, user) =>
  handler(
    { body: { email: user.email, password: "StrongPass1!" } },
    response()
  );

test("Super Admin credentials are rejected by public login and accepted only by platform-control login", async () => {
  const superAdmin = {
    _id: { toString: () => "platform-owner-id" },
    name: "Platform Owner",
    email: "owner@example.com",
    phone: "+1 555 123 4567",
    password: "hashed-password",
    role: "superAdmin",
    authVersion: 0,
    isActive: true,
    isEmailVerified: true,
  };
  let issuedSessions = 0;
  const dependencies = {
    UserModel: {
      findOne: () => ({ select: async () => superAdmin }),
    },
    bcryptLibrary: { compare: async () => true },
    tokenGenerator: () => "short-lived-access-token",
    sessions: {
      issueRefreshToken: async () => {
        issuedSessions += 1;
        return { token: "opaque-refresh-token" };
      },
    },
    setRefreshCookie: () => {},
  };

  const publicLogin = createLoginUserController({
    ...dependencies,
    excludedRoles: ["superAdmin"],
  });
  const publicResponse = await loginRequest(publicLogin, superAdmin);
  assert.equal(publicResponse.statusCode, 401);
  assert.equal(issuedSessions, 0);

  const platformLogin = createLoginUserController({
    ...dependencies,
    requiredRole: "superAdmin",
  });
  const platformResponse = await loginRequest(platformLogin, superAdmin);
  assert.equal(platformResponse.statusCode, 200);
  assert.equal(platformResponse.body.token, "short-lived-access-token");
  assert.equal(platformResponse.body.user.role, "superAdmin");
  assert.equal(issuedSessions, 1);
});

test("platform-control login rejects valid credentials belonging to a non-Super Admin", async () => {
  const user = {
    _id: { toString: () => "member-id" },
    email: "member@example.com",
    password: "hashed-password",
    role: "user",
    isActive: true,
    isEmailVerified: true,
  };
  const platformLogin = createLoginUserController({
    requiredRole: "superAdmin",
    UserModel: { findOne: () => ({ select: async () => user }) },
    bcryptLibrary: { compare: async () => true },
    sessions: { issueRefreshToken: async () => assert.fail("must not issue a session") },
  });

  const result = await loginRequest(platformLogin, user);
  assert.equal(result.statusCode, 401);
  assert.equal(result.body.message, "Invalid email or password");
});

test("platform owner bootstrap hashes the password and is one-time", async () => {
  const users = [];
  const bootstrapClaims = [];
  const UserModel = {
    countDocuments: async () => users.filter((user) => user.role === "superAdmin").length,
    create: async (user) => {
      users.push(user);
      return { _id: "owner-id", email: user.email };
    },
  };
  const BootstrapModel = {
    create: async (claim) => {
      if (bootstrapClaims.length) {
        const error = new Error("duplicate claim");
        error.code = 11000;
        throw error;
      }
      bootstrapClaims.push(claim);
    },
    updateOne: async (filter, update) => {
      assert.equal(filter.claimId, "bootstrap-claim");
      assert.equal(update.$set.owner, "owner-id");
    },
    deleteOne: async () => {},
  };
  const owner = await bootstrapPlatformOwner({
    UserModel,
    BootstrapModel,
    bcryptLibrary: { hash: async (value, rounds) => `hash-${rounds}-${value}` },
    claimId: "bootstrap-claim",
    env: {
      PLATFORM_OWNER_NAME: "Platform Owner",
      PLATFORM_OWNER_EMAIL: " OWNER@example.com ",
      PLATFORM_OWNER_PHONE: "+1 555 123 4567",
      PLATFORM_OWNER_PASSWORD: "StrongPass1!",
    },
  });

  assert.deepEqual(owner, { id: "owner-id", email: "owner@example.com" });
  assert.equal(users[0].role, "superAdmin");
  assert.equal(users[0].isEmailVerified, true);
  assert.equal(users[0].password, "hash-12-StrongPass1!");
  assert.equal(JSON.stringify(owner).includes("StrongPass1!"), false);
  await assert.rejects(
    bootstrapPlatformOwner({
      UserModel,
      BootstrapModel,
      env: {
        PLATFORM_OWNER_NAME: "Another Owner",
        PLATFORM_OWNER_EMAIL: "another@example.com",
        PLATFORM_OWNER_PHONE: "+1 555 123 4567",
        PLATFORM_OWNER_PASSWORD: "AnotherPass2!",
      },
    }),
    /already exists/
  );
});
