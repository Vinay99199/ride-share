import assert from "node:assert/strict";
import test from "node:test";
import { createLoginUserController } from "../src/controllers/auth.controller.js";
import { createRefreshController } from "../src/controllers/session.controller.js";
import { createAuthMiddleware } from "../src/middleware/auth.middleware.js";
import requireSuperAdmin from "../src/middleware/superAdmin.middleware.js";
import { createSocketAuthentication } from "../src/realtime/tracking.socket.js";
import adminRoutes from "../src/routes/admin.routes.js";
import authRoutes from "../src/routes/auth.routes.js";
import organizationDashboardRoutes from "../src/routes/organizationDashboard.routes.js";
import { ORGANIZATION_PERMISSIONS } from "../src/permissions/organizationPermissions.js";
import User from "../src/models/User.js";
import { refreshTokenCookieName } from "../src/services/session.service.js";

const legacyReviewer = {
  _id: "65a1234567890abcdef12345",
  role: "platformIdentityReviewer",
  isActive: true,
  isEmailVerified: true,
  authVersion: 0,
};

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
  clearCookie(name) {
    this.clearedCookie = name;
    return this;
  },
});

const routesAt = (router, path) =>
  router.stack
    .filter((layer) => layer.route?.path === path)
    .map((layer) => layer.route);

test("legacy reviewer role is not available for new User records", () => {
  assert.ok(!User.schema.path("role").enumValues.includes("platformIdentityReviewer"));
});

test("public login rejects a historical reviewer account", async () => {
  const login = createLoginUserController({
    excludedRoles: ["superAdmin", "platformIdentityReviewer"],
    UserModel: {
      findOne: () => ({ select: async () => ({ ...legacyReviewer, password: "hash" }) }),
    },
    bcryptLibrary: { compare: async () => true },
    logger: { error() {} },
  });
  const res = response();
  await login({ body: { email: "legacy-reviewer@example.com", password: "password" } }, res);
  assert.equal(res.statusCode, 401);
});

test("legacy reviewer access tokens and refresh sessions are rejected", async () => {
  const authenticate = createAuthMiddleware({
    jwtLibrary: {
      verify: () => ({
        id: legacyReviewer._id,
        authVersion: 0,
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    },
    UserModel: {
      findById: () => ({
        select: async () => legacyReviewer,
      }),
    },
    sessions: {
      isRevoked: async () => assert.fail("retired role must be rejected before session lookup"),
    },
    secret: "test-secret",
    isDatabaseReady: () => true,
    logger: { error() {} },
  });
  const accessResponse = response();
  await authenticate(
    { headers: { authorization: "Bearer header.payload.signature" } },
    accessResponse,
    () => assert.fail("retired role must not reach protected routes")
  );
  assert.equal(accessResponse.statusCode, 401);

  let revokedFamily;
  const refresh = createRefreshController({
    sessions: {
      getRefreshSession: async () => ({
        user: legacyReviewer._id,
        authVersion: 0,
        familyId: "legacy-family",
        expiresAt: new Date(Date.now() + 60_000),
      }),
      revokeRefreshFamily: async (familyId) => { revokedFamily = familyId; },
      rotateRefreshToken: async () => assert.fail("retired role refresh must not rotate"),
    },
    UserModel: {
      findById: () => ({
        select: async () => legacyReviewer,
      }),
    },
    now: () => new Date(),
    logger: { error() {} },
  });
  const refreshResponse = response();
  await refresh(
    { cookies: { [refreshTokenCookieName]: "legacy-refresh-token" } },
    refreshResponse
  );
  assert.equal(refreshResponse.statusCode, 401);
  assert.equal(refreshResponse.clearedCookie, refreshTokenCookieName);
  assert.equal(revokedFamily, "legacy-family");
});

test("legacy reviewer access is rejected by Socket.IO authentication", async () => {
  const authenticate = createSocketAuthentication({
    jwtLibrary: {
      verify: () => ({
        id: legacyReviewer._id,
        authVersion: 0,
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    },
    UserModel: {
      findById: () => ({
        select: async () => legacyReviewer,
      }),
    },
    sessions: { isRevoked: async () => false },
    secret: "test-secret",
  });
  let authError;
  await authenticate(
    { handshake: { auth: { token: "header.payload.signature" } } },
    (error) => { authError = error; }
  );
  assert.equal(authError.message, "Unauthorized");
});

test("identity review APIs are Platform Owner-only and organization review routes are absent", () => {
  for (const [path, method] of [
    ["/identity-verifications", "get"],
    ["/identity-verifications/pending", "get"],
    ["/identity-verifications/:verificationId/review", "patch"],
  ]) {
    const route = routesAt(adminRoutes, path).find((candidate) => candidate.methods[method]);
    assert.ok(route, `expected ${method.toUpperCase()} ${path}`);
    assert.ok(
      route.stack.some((layer) => layer.handle === requireSuperAdmin),
      `${method.toUpperCase()} ${path} must require Platform Owner`
    );
  }

  const authPaths = authRoutes.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);
  assert.ok(!authPaths.some((path) => String(path).includes("identity-reviewer")));
  const organizationPaths = organizationDashboardRoutes.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);
  assert.ok(!organizationPaths.some((path) => String(path).includes("identity-verifications")));
  assert.ok(!Object.values(ORGANIZATION_PERMISSIONS).some((permission) => permission.startsWith("identity.")));
});

test("Platform Owner identity APIs remain protected by the super-admin role", () => {
  const res = response();
  let reached = false;
  requireSuperAdmin(
    { user: { role: "organizationAdmin" } },
    res,
    () => { reached = true; }
  );
  assert.equal(res.statusCode, 403);
  assert.equal(reached, false);
});
