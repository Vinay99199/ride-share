import assert from "node:assert/strict";
import test from "node:test";
import {
  configureTrustedProxy,
  createOriginValidator,
  getAllowedOrigins,
  parseClientOrigins,
  validateEnvironment,
} from "../src/config/runtime.js";
import { assertTransactionCompatibleTopology } from "../src/config/db.js";

test("development CORS allows local frontend origins and rejects unknown hosts", async () => {
  const validator = createOriginValidator({ NODE_ENV: "development" });
  await new Promise((resolve, reject) => {
    validator("http://127.0.0.1:5173", (error, allowed) => {
      if (error || !allowed) reject(error ?? new Error("origin denied"));
      else resolve();
    });
  });
  await new Promise((resolve) => {
    validator("https://untrusted.example", (error) => {
      assert.equal(error.statusCode, 403);
      resolve();
    });
  });
});

test("production origins require valid HTTPS origins", () => {
  assert.deepEqual(
    parseClientOrigins("https://app.example,https://admin.example", {
      requireHttps: true,
    }),
    ["https://app.example", "https://admin.example"]
  );
  assert.throws(
    () => parseClientOrigins("https://app.example/path", { requireHttps: true }),
    /valid HTTPS origins/
  );
  assert.throws(
    () => parseClientOrigins("http://app.example", { requireHttps: true }),
    /valid HTTPS origins/
  );
  assert.deepEqual(getAllowedOrigins({ NODE_ENV: "production" }), []);
});

test("Render production proxy trust is limited to one hop", () => {
  const settings = new Map();
  const app = { set: (key, value) => settings.set(key, value) };
  configureTrustedProxy(app, { NODE_ENV: "production" });
  assert.equal(settings.get("trust proxy"), 1);
  configureTrustedProxy(app, { NODE_ENV: "development" });
  assert.equal(settings.get("trust proxy"), false);
});

test("production MongoDB topology must support transactions", () => {
  assert.doesNotThrow(() => assertTransactionCompatibleTopology({ setName: "rs0" }));
  assert.doesNotThrow(() => assertTransactionCompatibleTopology({ msg: "isdbgrid" }));
  assert.throws(
    () => assertTransactionCompatibleTopology({ isWritablePrimary: true }),
    /replica set or sharded cluster/
  );
});

test("startup validates required variables, port, production secret, CORS, and email settings", () => {
  const development = {
    NODE_ENV: "development",
    MONGO_URI: "mongodb://localhost/test",
    JWT_SECRET: "development-secret",
    REFRESH_TOKEN_SECRET: "different-development-refresh-secret-123",
  };
  const production = {
    ...development,
    NODE_ENV: "production",
    JWT_SECRET: "j".repeat(32),
    REFRESH_TOKEN_SECRET: "r".repeat(32),
    CLIENT_URL: "https://app.example",
    FRONTEND_URL: "https://app.example",
    GMAIL_USER: "avonex.sender@gmail.com",
    GOOGLE_CLIENT_ID: "google-client-id",
    GOOGLE_CLIENT_SECRET: "google-client-secret",
    GOOGLE_REFRESH_TOKEN: "google-refresh-token",
    ORGANIZATION_CODE_HASH_SECRET: "o".repeat(32),
    ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET: "m".repeat(32),
    MFA_ENCRYPTION_KEY: "a".repeat(64),
  };
  assert.equal(validateEnvironment(development).port, 5000);
  assert.throws(
    () => validateEnvironment({ ...development, PORT: "70000" }),
    /PORT must be/
  );
  assert.throws(
    () =>
      validateEnvironment({
      ...production,
      JWT_SECRET: "short",
      }),
    /at least 32 characters/
  );
  assert.throws(
    () =>
      validateEnvironment({
      ...production,
      CLIENT_URL: "http://app.example",
      FRONTEND_URL: "http://app.example",
      }),
    /valid HTTPS origins/
  );
  assert.throws(
    () => validateEnvironment({ ...production, FRONTEND_URL: "https://other.example" }),
    /must be one of the CLIENT_URL origins/
  );
  assert.throws(
    () => validateEnvironment({ ...production, FRONTEND_URL: "" }),
    /FRONTEND_URL must contain/
  );
  assert.throws(
    () => validateEnvironment({ ...production, ORGANIZATION_CODE_HASH_SECRET: "short" }),
    /ORGANIZATION_CODE_HASH_SECRET must be at least 32 characters/
  );
  assert.throws(
    () => validateEnvironment({ ...production, ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET: "short" }),
    /ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET must be at least 32 characters/
  );
  assert.throws(
    () => validateEnvironment({
      ...production,
      ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET: production.ORGANIZATION_CODE_HASH_SECRET,
    }),
    /must be separate from other production secrets/
  );
  assert.throws(
    () => validateEnvironment({ ...production, GMAIL_USER: "" }),
    /Missing required environment variables: GMAIL_USER/
  );
  assert.throws(
    () => validateEnvironment({ ...production, GOOGLE_CLIENT_ID: "" }),
    /Missing required environment variables: GOOGLE_CLIENT_ID/
  );
  assert.throws(
    () => validateEnvironment({ ...production, GOOGLE_CLIENT_SECRET: "" }),
    /Missing required environment variables: GOOGLE_CLIENT_SECRET/
  );
  assert.throws(
    () => validateEnvironment({ ...production, GOOGLE_REFRESH_TOKEN: "" }),
    /Missing required environment variables: GOOGLE_REFRESH_TOKEN/
  );
  assert.equal(validateEnvironment(production).port, 5000);
  assert.throws(
    () => validateEnvironment({
      ...development,
      JWT_SECRET: "same-secret",
      REFRESH_TOKEN_SECRET: "same-secret",
    }),
    /must be different/
  );
  assert.throws(
    () => validateEnvironment({
      ...development,
      REFRESH_TOKEN_SECRET: "short",
    }),
    /at least 32 characters/
  );
});
