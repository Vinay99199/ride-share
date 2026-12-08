import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createOrganizationOfficialEmailChangeController } from "../src/controllers/organizationOfficialEmailChange.controller.js";
import { hashOrganizationCode } from "../src/services/organizationCode.service.js";

const adminId = "65a1234567890abcdef10001";
const organizationId = "65a1234567890abcdef10002";
const changeId = "65a1234567890abcdef10003";
const nowValue = new Date("2026-12-07T10:00:00.000Z");
const key = "test-only-organization-email-key";
const oldEmail = "office@example.org";
const newEmail = "new-office@example.org";
const otp = "431207";

const response = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const matches = (record, filter) => {
  if (!record) return false;
  for (const [field, expected] of Object.entries(filter)) {
    if (field === "$or") {
      if (!expected.some((clause) => matches(record, clause))) return false;
      continue;
    }
    const actual = record[field];
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      if ("$ne" in expected && String(actual) === String(expected.$ne)) return false;
      if ("$in" in expected && !expected.$in.includes(actual)) return false;
      if ("$gt" in expected && !(new Date(actual) > expected.$gt)) return false;
      if ("$lte" in expected && !(new Date(actual) <= expected.$lte)) return false;
      if ("$lt" in expected && !(actual < expected.$lt)) return false;
      if ("$exists" in expected && (actual !== undefined) !== expected.$exists) return false;
      continue;
    }
    if (String(actual) !== String(expected)) return false;
  }
  return true;
};

const query = (value) => ({
  select() { return this; },
  session() { return this; },
  lean: async () => value,
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

const digest = (id, email, code) =>
  createHmac("sha256", key).update(`${id}:${email}:${code}`).digest("hex");

const createHarness = ({
  conflictUser,
  emailFailure,
  failNextTransaction,
  otpGenerator = () => otp,
} = {}) => {
  const organization = {
    _id: organizationId,
    adminId,
    officialEmail: oldEmail,
    supportEmail: oldEmail,
    isActive: true,
    approvalStatus: "approved",
    organizationCode: "OLD-PLAINTEXT-CODE",
    organizationCodeHash: "old-hash",
    pendingOrganizationCodeHash: "pending-hash",
    legacyOrganizationCodeHash: "legacy-hash",
    organizationPasswordHash: "old-password-hash",
    organizationCodeAccessEnabled: true,
  };
  const user = {
    _id: adminId,
    name: "Main Admin",
    email: oldEmail,
    password: "password-hash",
    role: "organizationAdmin",
    organization: organizationId,
    isActive: true,
    isEmailVerified: true,
    authVersion: 4,
  };
  const membership = {
    user: adminId,
    organization: organizationId,
    status: "active",
    emailVerified: true,
    organizationEmail: oldEmail,
    verificationSource: "domain_otp",
  };
  const records = [];
  const emails = [];
  const audits = [];
  const sideEffects = { revoked: [], disconnected: [], cookieCleared: 0 };
  let pendingReadTarget = 0;
  let pendingReadCount = 0;
  let releasePendingReads;
  let pendingReads;
  let clock = new Date(nowValue);
  let nextTransactionFails = failNextTransaction === true;
  class TestObjectId {
    toString() { return changeId; }
  }
  const controller = createOrganizationOfficialEmailChangeController({
    OrganizationModel: {
      findOne: (filter) => query(
        matches(organization, filter) ? organization :
          filter.officialEmail && organization.officialEmail === filter.officialEmail
            ? organization
            : null
      ),
      findOneAndUpdate: async (filter, update) => {
        if (!matches(organization, filter)) return null;
        Object.assign(organization, update.$set || {});
        for (const field of Object.keys(update.$unset || {})) delete organization[field];
        return organization;
      },
    },
    MembershipModel: {
      findOneAndUpdate: async (filter, update) => {
        if (!matches(membership, filter)) return null;
        Object.assign(membership, update.$set || {});
        return membership;
      },
    },
    UserModel: {
      findById: () => query(user),
      findOne: (filter) => {
        if (conflictUser && matches(conflictUser, filter)) return query(conflictUser);
        return query(matches(user, filter) ? user : null);
      },
      findOneAndUpdate: async (filter, update) => {
        if (!matches(user, filter)) return null;
        Object.assign(user, update.$set || {});
        for (const field of Object.keys(update.$unset || {})) delete user[field];
        for (const [field, amount] of Object.entries(update.$inc || {})) {
          user[field] = (user[field] || 0) + amount;
        }
        return user;
      },
    },
    ApplicationModel: { findOne: () => query(null) },
    SetupModel: { findOne: () => query(null) },
    ChangeModel: {
      findOne: (filter) => {
        const stored = records.find((record) => matches(record, filter)) || null;
        if (!stored || !pendingReadTarget) return query(stored);
        const snapshot = {
          ...stored,
          save: async function save() {
            Object.assign(stored, {
              status: this.status,
              otpHash: this.otpHash,
              otpAttempts: this.otpAttempts,
              otpExpiresAt: this.otpExpiresAt,
              otpSentAt: this.otpSentAt,
            });
          },
        };
        const read = async () => {
          pendingReadCount += 1;
          if (pendingReadCount === pendingReadTarget) releasePendingReads();
          await pendingReads;
          return snapshot;
        };
        return {
          select() { return this; },
          session() { return this; },
          lean: read,
          then(resolve, reject) { return read().then(resolve, reject); },
        };
      },
      create: async (values) => {
        const created = values.map((value) => ({
          ...value,
          save: async function save() {},
        }));
        records.push(...created);
        return created;
      },
      updateMany: async (filter, update) => {
        for (const record of records.filter((candidate) => matches(candidate, filter))) {
          Object.assign(record, update.$set || {});
          for (const field of Object.keys(update.$unset || {})) delete record[field];
        }
      },
      deleteMany: async (filter) => {
        for (let index = records.length - 1; index >= 0; index -= 1) {
          if (matches(records[index], filter)) records.splice(index, 1);
        }
      },
      findOneAndUpdate: async (filter, update) => {
        const record = records.find((candidate) => matches(candidate, filter));
        if (!record) return null;
        Object.assign(record, update.$set || {});
        for (const field of Object.keys(update.$unset || {})) delete record[field];
        const selectedRecord = { ...record };
        delete selectedRecord.otpHash;
        return selectedRecord;
      },
      updateOne: async (filter, update) => {
        const record = records.find((candidate) => matches(candidate, filter));
        if (!record) return { modifiedCount: 0 };
        Object.assign(record, update.$set || {});
        for (const field of Object.keys(update.$unset || {})) delete record[field];
        for (const [field, amount] of Object.entries(update.$inc || {})) {
          record[field] = (record[field] || 0) + amount;
        }
        return { modifiedCount: 1 };
      },
    },
    AuditModel: {
      create: async (values) => {
        audits.push(...values);
        return values;
      },
    },
    bcryptLibrary: {
      compare: async (value, hash) => value === "correct-password" && hash === "password-hash",
    },
    mongoose: {
      Types: { ObjectId: TestObjectId },
      isValidObjectId: (id) => /^[a-f\d]{24}$/i.test(id),
      startSession: async () => ({
        withTransaction: async (operation) => {
          if (nextTransactionFails) {
            nextTransactionFails = false;
            throw new Error("transaction unavailable");
          }
          return operation();
        },
        endSession: async () => {},
      }),
    },
    sessions: {
      revokeAllRefreshTokens: async (id) => sideEffects.revoked.push(String(id)),
    },
    clearRefreshCookie: () => { sideEffects.cookieCleared += 1; },
    disconnectSockets: async (id) => sideEffects.disconnected.push(id),
    emailSender: async (message) => {
      if (emailFailure) throw new Error("smtp unavailable");
      emails.push(message);
    },
    organizationCodeHasher: (code) => hashOrganizationCode(code, key),
    otpGenerator,
    secret: () => key,
    now: () => new Date(clock),
    logger: { error() {} },
  });
  const request = (body, extra = {}) => ({
    user: { _id: adminId, role: "organizationAdmin" },
    organizationAdmin: { user: adminId, type: "main" },
    organizationId,
    params: {},
    body,
    ...extra,
  });
  return {
    controller,
    request,
    organization,
    user,
    membership,
    records,
    emails,
    audits,
    sideEffects,
    failNextTransaction: () => { nextTransactionFails = true; },
    advanceTime: (milliseconds) => { clock = new Date(clock.getTime() + milliseconds); },
    snapshotPendingReads: (count) => {
      pendingReadTarget = count;
      pendingReads = new Promise((resolve) => { releasePendingReads = resolve; });
    },
  };
};

test("only the active Main Admin can request a change after credential reauthentication", async () => {
  const harness = createHarness();
  const denied = response();
  await harness.controller.requestChange(
    harness.request(
      { newEmail, currentPassword: "correct-password" },
      { organizationAdmin: { user: adminId, type: "sub" } }
    ),
    denied
  );
  assert.equal(denied.statusCode, 403);
  assert.equal(harness.emails.length, 0);

  const wrongPassword = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "wrong" }),
    wrongPassword
  );
  assert.equal(wrongPassword.statusCode, 401);
  assert.equal(harness.emails.length, 0);
});

test("code-only onboarded Main Admin can reauthenticate with the Organization Code", async () => {
  const harness = createHarness();
  const organizationCode = "staging-org-access-code";
  harness.organization.organizationCodeHash = hashOrganizationCode(
    organizationCode,
    key
  );

  const started = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: organizationCode }),
    started
  );
  assert.equal(started.statusCode, 201);
  assert.equal(harness.emails[0].to, newEmail);
  assert.equal(harness.organization.officialEmail, oldEmail);

  harness.advanceTime(60_000);
  const resent = response();
  await harness.controller.resendOtp(
    harness.request(
      { currentPassword: organizationCode },
      { params: { changeId } }
    ),
    resent
  );
  assert.equal(resent.statusCode, 200);
  assert.equal(harness.emails[1].to, newEmail);

  const verified = response();
  await harness.controller.verifyChange(
    harness.request({ otp }, { params: { changeId } }),
    verified
  );
  assert.equal(verified.statusCode, 200);
  assert.equal(harness.organization.officialEmail, newEmail);
});

test("new email is OTP-verified before application; success audits and invalidates access", async () => {
  const harness = createHarness();
  const started = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    started
  );

  assert.equal(started.statusCode, 201);
  assert.equal(started.body.recipient, "n***@example.org");
  assert.equal(harness.emails.length, 1);
  assert.equal(harness.emails[0].to, newEmail);
  assert.match(harness.emails[0].message, new RegExp(otp));
  assert.equal(harness.organization.officialEmail, oldEmail);
  assert.equal(harness.records[0].otpHash, digest(changeId, newEmail, otp));
  assert.equal(JSON.stringify(started.body).includes(otp), false);
  assert.equal(JSON.stringify(harness.audits).includes(otp), false);

  const tooSoon = response();
  await harness.controller.resendOtp(
    harness.request(
      { currentPassword: "correct-password" },
      { params: { changeId } }
    ),
    tooSoon
  );
  assert.equal(tooSoon.statusCode, 429);

  harness.advanceTime(60_000);
  const resent = response();
  await harness.controller.resendOtp(
    harness.request(
      { currentPassword: "correct-password" },
      { params: { changeId } }
    ),
    resent
  );
  assert.equal(resent.statusCode, 200);
  assert.equal(harness.emails[1].to, newEmail);
  assert.equal(JSON.stringify(resent.body).includes(otp), false);

  const verified = response();
  await harness.controller.verifyChange(
    harness.request({ otp }, { params: { changeId } }),
    verified
  );

  assert.equal(verified.statusCode, 200);
  assert.equal(verified.body.organization.officialEmail, newEmail);
  assert.equal(verified.body.organization.organizationCodeAccessEnabled, false);
  assert.equal(harness.organization.officialEmail, newEmail);
  assert.equal(harness.organization.supportEmail, newEmail);
  assert.equal(harness.organization.organizationCodeAccessEnabled, false);
  assert.equal(harness.organization.organizationCodeHash, undefined);
  assert.equal(harness.organization.pendingOrganizationCodeHash, undefined);
  assert.equal(harness.organization.legacyOrganizationCodeHash, undefined);
  assert.equal(harness.organization.organizationPasswordHash, undefined);
  assert.equal(harness.user.email, newEmail);
  assert.equal(harness.user.isEmailVerified, true);
  assert.equal(harness.user.authVersion, 5);
  assert.equal(harness.membership.organizationEmail, newEmail);
  assert.equal(harness.audits.length, 1);
  assert.equal(harness.audits[0].action, "organization.official_email.change");
  assert.equal(harness.audits[0].organization, organizationId);
  assert.match(harness.audits[0].reason, /o\*\*\*@example\.org to n\*\*\*@example\.org/);
  assert.equal(harness.audits[0].reason.includes(newEmail), false);
  assert.ok(harness.audits[0].fieldsChanged.includes("organizationCodeCredentials"));
  assert.deepEqual(harness.sideEffects.revoked, [adminId]);
  assert.deepEqual(harness.sideEffects.disconnected, [adminId]);
  assert.equal(harness.sideEffects.cookieCleared, 1);
  assert.equal(harness.emails[2].to, oldEmail);
  assert.doesNotMatch(harness.emails[2].message, /\d{6}/);
  assert.equal(JSON.stringify(verified.body).includes(otp), false);
});

test("duplicate email conflicts are rejected without sending an OTP", async () => {
  const conflict = {
    _id: "65a1234567890abcdef19999",
    email: newEmail,
    role: "user",
  };
  const harness = createHarness({ conflictUser: conflict });
  const res = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    res
  );
  assert.equal(res.statusCode, 409);
  assert.equal(harness.emails.length, 0);
  assert.equal(harness.organization.officialEmail, oldEmail);
});

test("only one unexpired email change may be pending for an organization", async () => {
  const harness = createHarness();
  const first = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    first
  );
  const duplicate = response();
  await harness.controller.requestChange(
    harness.request({ newEmail: "another-office@example.org", currentPassword: "correct-password" }),
    duplicate
  );
  assert.equal(first.statusCode, 201);
  assert.equal(duplicate.statusCode, 409);
  assert.equal(harness.records.length, 1);
  assert.equal(harness.emails.length, 1);
});

test("invalid and expired OTPs cannot apply an email change; attempts are capped", async () => {
  const harness = createHarness();
  const started = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    started
  );

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const invalid = response();
    await harness.controller.verifyChange(
      harness.request({ otp: "000000" }, { params: { changeId } }),
      invalid
    );
    assert.equal(invalid.statusCode, 400);
  }
  const locked = response();
  await harness.controller.verifyChange(
    harness.request({ otp }, { params: { changeId } }),
    locked
  );
  assert.equal(locked.statusCode, 429);
  assert.equal(harness.organization.officialEmail, oldEmail);

  harness.records[0].otpAttempts = 0;
  harness.records[0].otpExpiresAt = new Date(nowValue.getTime() - 1);
  const expired = response();
  await harness.controller.verifyChange(
    harness.request({ otp }, { params: { changeId } }),
    expired
  );
  assert.equal(expired.statusCode, 410);
});

test("concurrent OTP resends issue only one new code", async () => {
  const codes = ["431207", "111111", "222222"];
  const harness = createHarness({ otpGenerator: () => codes.shift() });
  const started = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    started
  );
  harness.advanceTime(60_000);
  harness.snapshotPendingReads(2);

  const first = response();
  const second = response();
  await Promise.all([
    harness.controller.resendOtp(
      harness.request(
        { currentPassword: "correct-password" },
        { params: { changeId } }
      ),
      first
    ),
    harness.controller.resendOtp(
      harness.request(
        { currentPassword: "correct-password" },
        { params: { changeId } }
      ),
      second
    ),
  ]);

  assert.deepEqual([first.statusCode, second.statusCode].sort(), [200, 429]);
  assert.equal(harness.emails.length, 2);
});

test("concurrent invalid OTP attempts cannot exceed the attempt limit", async () => {
  const harness = createHarness();
  const started = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    started
  );
  harness.snapshotPendingReads(8);

  const attempts = Array.from({ length: 8 }, () => response());
  await Promise.all(attempts.map((res) =>
    harness.controller.verifyChange(
      harness.request({ otp: "000000" }, { params: { changeId } }),
      res
    )
  ));

  assert.equal(harness.records[0].otpAttempts, 5);
  const validAfterLimit = response();
  await harness.controller.verifyChange(
    harness.request({ otp }, { params: { changeId } }),
    validAfterLimit
  );
  assert.equal(validAfterLimit.statusCode, 429);
});

test("concurrent valid OTP verification applies the email change only once", async () => {
  const harness = createHarness();
  const started = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    started
  );
  harness.snapshotPendingReads(2);

  const first = response();
  const second = response();
  await Promise.all([
    harness.controller.verifyChange(
      harness.request({ otp }, { params: { changeId } }),
      first
    ),
    harness.controller.verifyChange(
      harness.request({ otp }, { params: { changeId } }),
      second
    ),
  ]);

  assert.deepEqual([first.statusCode, second.statusCode].sort(), [200, 409]);
  assert.equal(harness.organization.officialEmail, newEmail);
  assert.equal(harness.audits.length, 1);
});

test("email delivery failure never returns the OTP and leaves a resendable pending request", async () => {
  const harness = createHarness({ emailFailure: true });
  const res = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    res
  );
  assert.equal(res.statusCode, 502);
  assert.equal(res.body.retryable, true);
  assert.equal(res.body.changeId, changeId);
  assert.equal(JSON.stringify(res.body).includes(otp), false);
  assert.equal(harness.organization.officialEmail, oldEmail);
  assert.equal(harness.records[0].status, "delivery_pending");
});

test("failed database transaction does not apply the verified email or audit a decision", async () => {
  const harness = createHarness();
  const started = response();
  await harness.controller.requestChange(
    harness.request({ newEmail, currentPassword: "correct-password" }),
    started
  );

  harness.failNextTransaction();
  const failed = response();
  await harness.controller.verifyChange(
    harness.request({ otp }, { params: { changeId } }),
    failed
  );
  assert.equal(failed.statusCode, 500);
  assert.equal(harness.organization.officialEmail, oldEmail);
  assert.equal(harness.audits.length, 0);
});
