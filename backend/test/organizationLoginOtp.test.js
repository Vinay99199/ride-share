import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { createHmac } from "node:crypto";
import { createPlatformOrganizationSetupController } from "../src/controllers/platformOrganizationSetup.controller.js";
import { hashOrganizationCode } from "../src/services/organizationCode.service.js";

const secret = "organization-login-otp-test-secret";
const organizationId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const officialEmail = "office@example.edu";

const response = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  cookie(name, value, options) { this.cookieValue = { name, value, options }; },
});

const matches = (record, filter) => {
  if (!record) return false;
  return Object.entries(filter).every(([field, expected]) => {
    if (field === "$or") return expected.some((clause) => matches(record, clause));
    const actual = record[field];
    if (
      expected instanceof Date ||
      expected instanceof mongoose.Types.ObjectId ||
      expected === null ||
      typeof expected !== "object" ||
      Array.isArray(expected)
    ) {
      return String(actual) === String(expected);
    }
    if ("$in" in expected && !expected.$in.some((value) => String(value) === String(actual))) return false;
    if ("$ne" in expected && String(actual) === String(expected.$ne)) return false;
    if ("$gt" in expected && !(new Date(actual) > expected.$gt)) return false;
    if ("$gte" in expected && !(actual >= expected.$gte)) return false;
    if ("$lt" in expected && !(actual < expected.$lt)) return false;
    if ("$lte" in expected && !(new Date(actual) <= expected.$lte)) return false;
    if ("$type" in expected && !(expected.$type === "date" && actual instanceof Date)) return false;
    return true;
  });
};

const query = (resolve) => ({
  select() { return this; },
  lean: async () => resolve(),
  session() { return this; },
  then(onFulfilled, onRejected) {
    return Promise.resolve(resolve()).then(onFulfilled, onRejected);
  },
});

const createHarness = ({
  legacyCode = false,
  extraOrganizations = [],
  includeOrganization = true,
  organizationOverrides = {},
  adminOverrides = {},
  assignmentMissing = false,
  emailFailure = false,
} = {}) => {
  let time = new Date("2026-12-08T00:00:00.000Z");
  let otpCounter = 654321;
  const emails = [];
  const loginOtps = [];
  const logs = [];
  const refreshSessions = [];
  const organization = {
    _id: organizationId,
    name: "Example College",
    officialEmail,
    officialEmailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
    organizationCodeAccessEnabled: !legacyCode,
    ...(legacyCode
      ? { legacyOrganizationCodeHash: hashOrganizationCode("AVX-OLD-CODE", secret) }
      : { organizationCodeHash: hashOrganizationCode("Avx-New-Code", secret) }),
    adminId,
    isActive: true,
    approvalStatus: "approved",
    ...organizationOverrides,
  };
  const organizations = [
    ...(includeOrganization ? [organization] : []),
    ...extraOrganizations,
  ];
  const admin = {
    _id: adminId,
    name: "Main Admin",
    email: officialEmail,
    role: "organizationAdmin",
    organization: organizationId,
    authVersion: 3,
    isActive: true,
    isEmailVerified: true,
    ...adminOverrides,
  };
  const controller = createPlatformOrganizationSetupController({
    OrganizationModel: {
      findOne: (filter) => query(() => organizations.find((item) => matches(item, filter)) || null),
      find: (filter) => query(() => organizations.filter((item) => matches(item, filter))),
    },
    UserModel: {
      findOne: (filter) => query(() => matches(admin, filter) ? admin : null),
    },
    OrganizationAdminModel: {
      findOne: (filter) => query(() => !assignmentMissing && matches({
          user: adminId,
          organization: organizationId,
          type: "main",
          status: "active",
        }, filter)
        ? { user: adminId, organization: organizationId, type: "main", status: "active" }
        : null),
    },
    LoginOtpModel: {
      updateMany: async (filter, update) => {
        for (const loginOtp of loginOtps) {
          if (matches(loginOtp, filter)) Object.assign(loginOtp, update.$set || {});
        }
      },
      create: async ([record]) => {
        const created = { ...record };
        loginOtps.push(created);
        return [created];
      },
      findOne: (filter) => query(() => loginOtps.find((item) => matches(item, filter)) || null),
      findOneAndUpdate: (filter, update) => query(() => {
        const item = loginOtps.find((candidate) => matches(candidate, filter));
        if (!item) return null;
        Object.assign(item, update.$set || {});
        for (const [field, amount] of Object.entries(update.$inc || {})) {
          item[field] = (item[field] || 0) + amount;
        }
        return item;
      }),
      updateOne: async (filter, update) => {
        const item = loginOtps.find((candidate) => matches(candidate, filter));
        if (item) Object.assign(item, update.$set || {});
      },
    },
    emailSender: async (email) => {
      if (emailFailure) throw new Error("SMTP delivery failed");
      emails.push(email);
    },
    secret: () => secret,
    loginOtpGenerator: () => String(otpCounter++).padStart(6, "0"),
    tokenGenerator: () => "organization-access-token",
    sessions: {
      issueRefreshToken: async (session) => {
        refreshSessions.push(session);
        return { token: "secure-refresh-token" };
      },
    },
    setRefreshCookie: (res, token) => res.cookie("refresh", token, { httpOnly: true }),
    now: () => new Date(time),
    mongoose: {
      Types: mongoose.Types,
      isValidObjectId: mongoose.isValidObjectId,
      startSession: async () => ({
        withTransaction: async (operation) => operation(),
        endSession: async () => {},
      }),
    },
    logger: {
      info: (event, details) => logs.push({ level: "info", event, details }),
      warn: (event, details) => logs.push({ level: "warn", event, details }),
      error: (event, details) => logs.push({ level: "error", event, details }),
    },
  });
  return {
    controller,
    organization,
    admin,
    emails,
    loginOtps,
    logs,
    refreshSessions,
    advanceTime: (milliseconds) => { time = new Date(time.getTime() + milliseconds); },
  };
};

const requestLoginOtp = async (controller, code = "Avx-New-Code", email = officialEmail) => {
  const result = response();
  await controller.requestOrganizationLoginOtp(
    { body: { organizationCode: code, email } },
    result
  );
  return result;
};

const verifyOtp = async (controller, challengeId, otp) => {
  const result = response();
  await controller.verifyOrganizationLoginOtp({ body: { challengeId, otp } }, result);
  return result;
};

const rejectionReason = (logs) =>
  logs.find((entry) => entry.event === "organization.auth.challenge_rejected")
    ?.details?.reasonCode;

test("valid Organization Code and verified official email send OTP only to that email", async () => {
  const { controller, emails, loginOtps, logs } = createHarness();
  const result = await requestLoginOtp(controller);

  assert.equal(result.statusCode, 202);
  assert.ok(result.body.challengeId);
  assert.equal(result.body.message.includes("654321"), false);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, officialEmail);
  assert.match(emails[0].message, /654321/);
  assert.equal(emails[0].to.includes("representative"), false);
  assert.equal(loginOtps.length, 1);
  assert.equal(loginOtps[0].otpHash, createHmac("sha256", secret)
    .update(`organization-login:${result.body.challengeId}:${officialEmail}:654321`)
    .digest("hex"));
  assert.equal(loginOtps[0].expiresAt.getTime() - loginOtps[0].lastSentAt.getTime(), 5 * 60 * 1000);
  assert.equal(JSON.stringify(result.body).includes("654321"), false);
  assert.equal(JSON.stringify(loginOtps[0]).includes("654321"), false);
  assert.ok(logs.some((entry) => entry.event === "organization.auth.otp_sent"));
  assert.equal(logs.some((entry) => entry.event === "organization.auth.challenge_rejected"), false);
  const serializedLogs = JSON.stringify(logs);
  for (const sensitiveValue of [
    "Avx-New-Code",
    officialEmail,
    organizationId.toString(),
    adminId.toString(),
    "654321",
  ]) {
    assert.equal(serializedLogs.includes(sensitiveValue), false);
  }
});

test("wrong Organization Code and wrong official email are indistinguishable and send no OTP", async () => {
  const { controller, emails, logs } = createHarness();
  const wrongCode = await requestLoginOtp(controller, "wrong-code");
  const wrongEmail = await requestLoginOtp(controller, "Avx-New-Code", "other@example.edu");

  assert.equal(wrongCode.statusCode, 202);
  assert.equal(wrongEmail.statusCode, 202);
  assert.equal(wrongCode.body.message, wrongEmail.body.message);
  assert.deepEqual(Object.keys(wrongCode.body).sort(), Object.keys(wrongEmail.body).sort());
  assert.equal(emails.length, 0);
  assert.ok(logs.every((entry) => !JSON.stringify(entry).includes("wrong-code")));
  assert.equal(rejectionReason(logs.slice(0, 1)), "code_hash_mismatch");
  assert.equal(rejectionReason(logs.slice(1)), "organization_not_found");
});

test("organization lookup rejection logs only an allowlisted reason code", async () => {
  const cases = [
    [{ includeOrganization: false }, "Avx-New-Code", "organization_not_found"],
    [{ organizationOverrides: { isActive: false } }, "Avx-New-Code", "organization_inactive"],
    [{ organizationOverrides: { officialEmailVerifiedAt: undefined } }, "Avx-New-Code", "email_verification_missing"],
    [{ organizationOverrides: { approvalStatus: "suspended" } }, "Avx-New-Code", "organization_not_found"],
  ];

  for (const [options, code, expectedReason] of cases) {
    const { controller, logs, emails } = createHarness(options);
    const result = await requestLoginOtp(controller, code);

    assert.equal(result.statusCode, 202);
    assert.equal(result.body.success, true);
    assert.equal(emails.length, 0);
    assert.equal(rejectionReason(logs), expectedReason);
    assert.deepEqual(
      Object.keys(logs[0].details).sort(),
      ["reasonCode"]
    );
    assert.ok(
      new Set([
        "organization_not_found",
        "admin_missing",
        "admin_invalid",
        "main_assignment_missing",
        "organization_inactive",
        "email_verification_missing",
        "code_hash_mismatch",
      ]).has(rejectionReason(logs))
    );
  }
});

test("missing and invalid Main Admin records log distinct rejection reasons", async () => {
  const cases = [
    [{ organizationOverrides: { adminId: undefined } }, "admin_missing"],
    [{ adminOverrides: { role: "passenger" } }, "admin_invalid"],
    [{ adminOverrides: { isActive: false } }, "admin_invalid"],
    [{ adminOverrides: { organization: new mongoose.Types.ObjectId() } }, "admin_invalid"],
    [{ assignmentMissing: true }, "main_assignment_missing"],
  ];

  for (const [options, expectedReason] of cases) {
    const { controller, logs, emails } = createHarness(options);
    const result = await requestLoginOtp(controller);

    assert.equal(result.statusCode, 202);
    assert.equal(result.body.success, true);
    assert.equal(emails.length, 0);
    assert.equal(rejectionReason(logs), expectedReason);
  }
});

test("email delivery failure is logged separately and invalidates the OTP challenge", async () => {
  const { controller, logs, loginOtps } = createHarness({ emailFailure: true });
  const result = await requestLoginOtp(controller);

  assert.equal(result.statusCode, 202);
  assert.equal(result.body.success, true);
  assert.equal(logs.some((entry) => entry.event === "organization.auth.challenge_rejected"), false);
  assert.ok(logs.some((entry) =>
    entry.event === "Organization login OTP delivery failed:"
  ));
  assert.equal(loginOtps.length, 1);
  assert.equal(loginOtps[0].active, false);
});

test("correct OTP creates a normal Main Admin session scoped to its organization", async () => {
  const { controller, loginOtps, refreshSessions } = createHarness();
  const requested = await requestLoginOtp(controller);
  const verified = await verifyOtp(controller, requested.body.challengeId, "654321");

  assert.equal(verified.statusCode, 200);
  assert.equal(verified.body.token, "organization-access-token");
  assert.equal(String(verified.body.user.id), adminId.toString());
  assert.equal(String(verified.body.user.organization), organizationId.toString());
  assert.equal(String(verified.body.organization.id), organizationId.toString());
  assert.equal(verified.cookieValue.value, "secure-refresh-token");
  assert.equal(verified.cookieValue.options.httpOnly, true);
  assert.equal(refreshSessions.length, 1);
  assert.equal(refreshSessions[0].userId, adminId);
  assert.equal(refreshSessions[0].authVersion, 3);
  assert.equal(loginOtps[0].active, false);
  assert.ok(loginOtps[0].usedAt);
});

test("incorrect OTP increments attempts and disables the challenge after five failures", async () => {
  const { controller, loginOtps } = createHarness();
  const requested = await requestLoginOtp(controller);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await verifyOtp(controller, requested.body.challengeId, "000000");
    assert.equal(result.statusCode, 401);
    assert.equal(result.body.message.includes("654321"), false);
  }
  assert.equal(loginOtps[0].attempts, 5);
  assert.equal(loginOtps[0].active, false);
  const locked = await verifyOtp(controller, requested.body.challengeId, "654321");
  assert.equal(locked.statusCode, 401);
});

test("expired and reused OTPs cannot authenticate", async () => {
  const expiredHarness = createHarness();
  const expiredRequest = await requestLoginOtp(expiredHarness.controller);
  expiredHarness.advanceTime(5 * 60 * 1000 + 1);
  const expired = await verifyOtp(
    expiredHarness.controller,
    expiredRequest.body.challengeId,
    "654321"
  );
  assert.equal(expired.statusCode, 401);

  const reusedHarness = createHarness();
  const requested = await requestLoginOtp(reusedHarness.controller);
  const firstUse = await verifyOtp(reusedHarness.controller, requested.body.challengeId, "654321");
  const secondUse = await verifyOtp(reusedHarness.controller, requested.body.challengeId, "654321");
  assert.equal(firstUse.statusCode, 200);
  assert.equal(secondUse.statusCode, 401);
  assert.equal(reusedHarness.refreshSessions.length, 1);
});

test("OTP resend observes cooldown and invalidates the previously issued code", async () => {
  const { controller, emails, loginOtps, advanceTime } = createHarness();
  const requested = await requestLoginOtp(controller);
  const tooSoon = response();
  await controller.resendOrganizationLoginOtp(
    { body: { challengeId: requested.body.challengeId } },
    tooSoon
  );
  assert.equal(tooSoon.statusCode, 200);
  assert.equal(emails.length, 1);

  advanceTime(60_001);
  const resent = response();
  await controller.resendOrganizationLoginOtp(
    { body: { challengeId: requested.body.challengeId } },
    resent
  );
  assert.equal(resent.statusCode, 200);
  assert.equal(emails.length, 2);
  assert.equal(emails[1].to, officialEmail);
  const oldOtp = await verifyOtp(controller, requested.body.challengeId, "654321");
  assert.equal(oldOtp.statusCode, 401);
  const currentOtp = await verifyOtp(controller, requested.body.challengeId, "654322");
  assert.equal(currentOtp.statusCode, 200);
  assert.equal(loginOtps[0].active, false);
});

test("requesting a replacement OTP invalidates the previous challenge", async () => {
  const { controller, loginOtps } = createHarness();
  const first = await requestLoginOtp(controller);
  const second = await requestLoginOtp(controller);

  assert.equal(loginOtps.length, 2);
  assert.equal(loginOtps[0].active, false);
  assert.ok(loginOtps[0].invalidatedAt);
  assert.equal(loginOtps[1].active, true);
  assert.equal((await verifyOtp(controller, first.body.challengeId, "654321")).statusCode, 401);
  assert.equal((await verifyOtp(controller, second.body.challengeId, "654322")).statusCode, 200);
});

test("legacy password-code records can migrate to verified-email OTP without deleting hashes", async () => {
  const { controller, organization } = createHarness({ legacyCode: true });
  organization.organizationPasswordHash = "preserved-legacy-password-hash";
  organization.organizationCodeAccessEnabled = false;
  const requested = await requestLoginOtp(controller, "AVX-OLD-CODE");
  const verified = await verifyOtp(controller, requested.body.challengeId, "654321");

  assert.equal(verified.statusCode, 200);
  assert.equal(organization.organizationPasswordHash, "preserved-legacy-password-hash");
  assert.equal(organization.legacyOrganizationCodeHash, hashOrganizationCode("AVX-OLD-CODE", secret));
});
