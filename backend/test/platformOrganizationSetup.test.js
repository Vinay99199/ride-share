import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { createHmac } from "node:crypto";
import {
  createPlatformOrganizationSetupController,
} from "../src/controllers/platformOrganizationSetup.controller.js";

const ownerId = new mongoose.Types.ObjectId();
const organizationId = new mongoose.Types.ObjectId();
const owner = { _id: ownerId, role: "superAdmin" };
const secret = "organization-setup-test-secret";
const setupBody = {
  organizationName: "Example College",
  organizationType: "college",
  officialEmail: "office@example.edu",
  officialDomain: "example.edu",
  country: "India",
  state: "Uttar Pradesh",
  city: "Kanpur",
  address: "1 College Road",
  adminName: "Main Administrator",
  adminPhone: "+91 55555 55555",
  representativeEmail: "representative@example.net",
};

const response = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  cookie() {},
});

const query = (value) => ({
  select() { return this; },
  lean: async () => value,
  session() { return this; },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

const hashOtp = (setupId, email, otp) =>
  createHmac("sha256", secret)
    .update(`${setupId}:${email}:${otp}`)
    .digest("hex");

const createHarness = ({ failTransaction = false, existingEmailUser = null } = {}) => {
  const setupRecords = [];
  const organizations = [];
  const audits = [];
  const emails = [];
  const users = [];
  const notifications = [];
  let time = new Date("2026-12-07T10:00:00.000Z");
  let codeCount = 0;
  const matchSetup = (record, filter) => {
    if (!record) return false;
    for (const [field, expected] of Object.entries(filter)) {
      if (field === "$or") {
        if (!expected.some((clause) => matchSetup(record, clause))) return false;
        continue;
      }
      const actual = record[field];
      if (expected && typeof expected === "object" && !Array.isArray(expected)) {
        if ("$in" in expected && !expected.$in.includes(actual)) return false;
        if ("$gt" in expected && !(new Date(actual) > expected.$gt)) return false;
        if ("$lte" in expected && !(new Date(actual) <= expected.$lte)) return false;
        continue;
      }
      if (String(actual) !== String(expected)) return false;
    }
    return true;
  };
  const controller = createPlatformOrganizationSetupController({
    SetupModel: {
      create: async (record) => {
        const created = { ...record, save: async function save() {} };
        setupRecords.push(created);
        return created;
      },
      findOne: (filter) => query(setupRecords.find((record) => matchSetup(record, filter))),
      findOneAndUpdate: async (filter, update) => {
        const record = setupRecords.find((item) =>
          String(item._id) === String(filter._id) &&
          String(item.owner) === String(filter.owner) &&
          item.status === filter.status &&
          item.otpHash === filter.otpHash
        );
        if (!record) return null;
        Object.assign(record, update.$set || {});
        for (const field of Object.keys(update.$unset || {})) delete record[field];
        return record;
      },
      updateOne: async (filter, update) => {
        const record = setupRecords.find((item) => String(item._id) === String(filter._id));
        if (record) {
          Object.assign(record, update.$set || {});
          for (const [field, amount] of Object.entries(update.$inc || {})) {
            record[field] = (record[field] || 0) + amount;
          }
        }
      },
    },
    OrganizationModel: {
      findOne: (filter) => query(organizations.find((organization) =>
        Object.entries(filter).every(([field, expected]) => {
          if (field === "isActive" && expected && "$ne" in expected) {
            return organization.isActive !== expected.$ne;
          }
          return String(organization[field]) === String(expected);
        })
      ) || null),
      findById: (id) => ({
        select() { return this; },
        session() { return this; },
        lean: async () => organizations.find((organization) =>
          String(organization._id) === String(id)
        ) || null,
        then(resolve, reject) {
          return Promise.resolve(organizations.find((organization) =>
            String(organization._id) === String(id)
          ) || null).then(resolve, reject);
        },
      }),
      create: async ([record]) => {
        const created = {
          ...record,
          _id: organizationId,
          save: async function () {},
        };
        organizations.push(created);
        return [created];
      },
      findOneAndUpdate: async (filter, update) => {
        const organization = organizations.find((item) =>
          String(item._id) === String(filter._id)
        );
        if (!organization) return null;
        Object.assign(organization, update.$set || {});
        for (const field of Object.keys(update.$unset || {})) delete organization[field];
        return organization;
      },
    },
    ApplicationModel: { findOne: () => query(null) },
    DomainModel: {
      findOne: () => query(null),
      create: async () => [{}],
    },
    MembershipModel: {
      findOneAndUpdate: async () => ({}),
      findOne: () => query({ status: "active", emailVerified: true }),
    },
    OrganizationAdminModel: {
      findOneAndUpdate: async () => ({}),
      findOne: () => query({ type: "main", status: "active" }),
    },
    BootstrapModel: {
      findById: () => ({
        select() { return this; },
        lean: async () => ({ owner: ownerId }),
      }),
    },
    AuditModel: {
      create: async (records) => {
        audits.push(...records);
        return records;
      },
    },
    UserModel: {
      findOne: (filter) => query(
        existingEmailUser && filter.email === existingEmailUser.email
          ? existingEmailUser
          : users.find((user) => Object.entries(filter).every(([field, value]) =>
            String(user[field]) === String(value)
          )) || null
      ),
      findById: (id) => ({
        select() { return this; },
        session() { return this; },
        then(resolve, reject) {
          return Promise.resolve(users.find((user) => String(user._id) === String(id)) || null)
            .then(resolve, reject);
        },
      }),
      create: async ([record]) => {
        const user = {
          ...record,
          _id: new mongoose.Types.ObjectId(),
          authVersion: record.authVersion ?? 0,
          save: async function save() {},
        };
        users.push(user);
        return [user];
      },
    },
    emailSender: async (email) => { emails.push(email); },
    notifications: {
      notifyAfterCommit: async (records) => notifications.push(...records),
    },
    bcryptLibrary: {
      hash: async (password) => `hashed:${password}`,
      compare: async (password, hash) => hash === `hashed:${password}`,
    },
    secret: () => secret,
    membershipCodeHasher: (code) =>
      createHmac("sha256", secret).update(`membership:${code}`).digest("hex"),
    otpGenerator: () => "432109",
    codeGenerator: () => `${codeCount++ === 0 ? "a" : "b"}`.repeat(43),
    now: () => new Date(time),
    mongoose: {
      Types: mongoose.Types,
      isValidObjectId: mongoose.isValidObjectId,
      startSession: async () => ({
        withTransaction: async (operation) => {
          if (failTransaction) throw new Error("transaction unavailable");
          return operation();
        },
        endSession: async () => {},
      }),
    },
    tokenGenerator: () => "access-token",
    sessions: { issueRefreshToken: async () => ({ token: "refresh-token" }) },
    setRefreshCookie: () => {},
    logger: { error() {} },
  });
  return {
    controller,
    setupRecords,
    organizations,
    audits,
    emails,
    users,
    notifications,
    advanceTime: (milliseconds) => { time = new Date(time.getTime() + milliseconds); },
  };
};

test("only the bootstrap Platform Owner can start organization setup and OTP goes to the official email", async () => {
  const { controller, setupRecords, emails } = createHarness();
  const denied = response();
  await controller.createSetup(
    { user: { _id: ownerId, role: "organizationAdmin" }, body: setupBody },
    denied
  );
  assert.equal(denied.statusCode, 403);
  assert.equal(setupRecords.length, 0);

  const res = response();
  await controller.createSetup({ user: owner, body: setupBody }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.recipient, "o***@example.edu");
  assert.equal(setupRecords[0].officialEmail, "office@example.edu");
  assert.equal(setupRecords[0].otpHash, hashOtp(setupRecords[0]._id, "office@example.edu", "432109"));
  assert.equal(emails[0].to, "office@example.edu");
  assert.match(emails[0].message, /Do not share it with the organization representative/);
  assert.equal(emails.some((email) => email.to === setupBody.representativeEmail), false);
  assert.equal(JSON.stringify(res.body).includes("432109"), false);
});

test("email verification creates an organization without setting an organization password", async () => {
  const {
    controller,
    setupRecords,
    organizations,
    audits,
    emails,
    users,
    notifications,
  } = createHarness();
  const started = response();
  await controller.createSetup({ user: owner, body: setupBody }, started);
  const setupId = String(started.body.setupId);
  const verified = response();
  await controller.verifyEmail(
    { user: owner, params: { setupId }, body: { otp: "432109" } },
    verified
  );

  assert.equal(verified.statusCode, 200);
  assert.equal(verified.body.success, true);
  assert.equal(verified.body.organization.id, String(organizationId));
  assert.equal(Object.hasOwn(verified.body, "organizationCode"), false);
  assert.equal(organizations.length, 1);
  assert.equal(organizations[0].officialEmail, "office@example.edu");
  assert.equal(organizations[0].organizationCode, undefined);
  assert.equal(organizations[0].organizationPasswordHash, undefined);
  assert.ok(organizations[0].officialEmailVerifiedAt instanceof Date);
  assert.equal(organizations[0].organizationCodeHash.length, 64);
  assert.equal(organizations[0].membershipCodeHash.length, 64);
  assert.notEqual(organizations[0].organizationCodeHash, organizations[0].membershipCodeHash);
  assert.equal(organizations[0].organizationCodeAccessEnabled, true);
  assert.equal(users[0].email, "office@example.edu");
  assert.equal(users[0].isEmailVerified, true);
  assert.equal(users[0].role, "organizationAdmin");
  assert.equal(users[0].verificationStatus, "not_submitted");
  assert.equal(users[0].identityVerification, undefined);
  assert.equal(emails[1].to, "office@example.edu");
  assert.match(emails[1].message, /Organization Code is/);
  assert.match(emails[1].message, /single-use login OTP/);
  assert.equal(emails[1].actionUrl, "http://localhost:5173/organization-access");
  assert.equal(emails.some((email) => email.to === setupBody.representativeEmail), false);
  assert.equal(setupRecords[0].status, "completed");
  assert.ok(audits.some((record) => record.action === "organization.onboarding.complete"));
  assert.ok(audits.some((record) => record.action === "organization.code.issue"));
  assert.equal(notifications.length, 1);
  assert.equal(String(notifications[0].recipient), String(users[0]._id));
  assert.equal(notifications[0].type, "organization_access_ready");
  assert.equal(JSON.stringify(notifications[0]).includes("a".repeat(43)), false);
  assert.equal(JSON.stringify(audits).includes("a".repeat(43)), false);
});

test("incorrect, malformed, or expired OTP cannot create an organization", async () => {
  const { controller, organizations, setupRecords } = createHarness();
  const started = response();
  await controller.createSetup({ user: owner, body: setupBody }, started);
  const malformed = response();
  await controller.verifyEmail(
    { user: owner, params: { setupId: String(started.body.setupId) }, body: { otp: "abc" } },
    malformed
  );
  assert.equal(malformed.statusCode, 400);

  const invalid = response();
  await controller.verifyEmail(
    { user: owner, params: { setupId: String(started.body.setupId) }, body: { otp: "000000" } },
    invalid
  );
  assert.equal(invalid.statusCode, 400);
  assert.equal(setupRecords[0].otpAttempts, 1);
  assert.equal(organizations.length, 0);
});

test("duplicate pending organization submissions are rejected without another email", async () => {
  const { controller, setupRecords, emails } = createHarness();
  const first = response();
  await controller.createSetup({ user: owner, body: setupBody }, first);
  const duplicate = response();
  await controller.createSetup({ user: owner, body: setupBody }, duplicate);

  assert.equal(first.statusCode, 201);
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.body.code, "ORGANIZATION_SETUP_ALREADY_PENDING");
  assert.equal(setupRecords.length, 1);
  assert.equal(emails.length, 1);
});

test("organizations sharing an email domain can start independent pending setups", async () => {
  const { controller, setupRecords } = createHarness();
  const first = response();
  await controller.createSetup({ user: owner, body: setupBody }, first);
  const second = response();
  await controller.createSetup({
    user: owner,
    body: {
      ...setupBody,
      organizationName: "Another College",
      officialEmail: "office2@example.edu",
      representativeEmail: "representative2@example.net",
    },
  }, second);

  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 201);
  assert.equal(setupRecords.length, 2);
});

test("an organization email already linked to a user account is rejected", async () => {
  const { controller, setupRecords, emails } = createHarness({
    existingEmailUser: { _id: "65a1234567890abcdef19999", email: setupBody.officialEmail },
  });
  const res = response();
  await controller.createSetup({ user: owner, body: setupBody }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "ORGANIZATION_EMAIL_ACCOUNT_EXISTS");
  assert.equal(setupRecords.length, 0);
  assert.equal(emails.length, 0);
});

test("OTP expires after ten minutes, wrong attempts are capped, and resend waits one minute", async () => {
  const { controller, setupRecords, emails, advanceTime } = createHarness();
  const started = response();
  await controller.createSetup({ user: owner, body: setupBody }, started);
  const setupId = String(started.body.setupId);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const invalid = response();
    await controller.verifyEmail(
      { user: owner, params: { setupId }, body: { otp: "000000" } },
      invalid
    );
    assert.equal(invalid.statusCode, 400);
  }
  const locked = response();
  await controller.verifyEmail(
    { user: owner, params: { setupId }, body: { otp: "432109" } },
    locked
  );
  assert.equal(locked.statusCode, 429);

  const tooSoon = response();
  await controller.resendOtp(
    { user: owner, params: { setupId } },
    tooSoon
  );
  assert.equal(tooSoon.statusCode, 429);
  assert.equal(emails.length, 1);

  advanceTime(60_000);
  const resent = response();
  await controller.resendOtp(
    { user: owner, params: { setupId } },
    resent
  );
  assert.equal(resent.statusCode, 200);
  assert.equal(emails.length, 2);
  assert.equal(emails[1].to, setupBody.officialEmail);
  assert.equal(JSON.stringify(resent.body).includes("432109"), false);

  advanceTime(10 * 60 * 1000 + 1);
  const expired = response();
  await controller.verifyEmail(
    { user: owner, params: { setupId }, body: { otp: "432109" } },
    expired
  );
  assert.equal(expired.statusCode, 410);
});

test("transaction failure leaves no organization or code credentials", async () => {
  const { controller, setupRecords, organizations, emails } = createHarness({
    failTransaction: true,
  });
  const started = response();
  await controller.createSetup({ user: owner, body: setupBody }, started);
  const failed = response();
  await controller.verifyEmail(
    {
      user: owner,
      params: { setupId: String(started.body.setupId) },
      body: { otp: "432109" },
    },
    failed
  );

  assert.equal(failed.statusCode, 500);
  assert.equal(setupRecords[0].status, "otp_pending");
  assert.equal(organizations.length, 0);
  assert.equal(emails.length, 1);
});

test("verified access-code reissue rotates the keyed hash and invalidates the previous code", async () => {
  const { controller, setupRecords, organizations, emails } = createHarness();
  const started = response();
  await controller.createSetup({ user: owner, body: setupBody }, started);
  const created = response();
  await controller.verifyEmail(
    { user: owner, params: { setupId: String(started.body.setupId) }, body: { otp: "432109" } },
    created
  );
  organizations[0].organizationPasswordHash = "preserved-legacy-password-hash";
  const previousHash = organizations[0].organizationCodeHash;

  const reissue = response();
  await controller.createReissue(
    { user: owner, params: { organizationId: String(organizationId) } },
    reissue
  );
  assert.equal(reissue.statusCode, 201);
  assert.equal(organizations[0].organizationCodeHash, previousHash);
  assert.equal(JSON.stringify(reissue.body).includes("b".repeat(43)), false);

  const verified = response();
  await controller.verifyEmail(
    { user: owner, params: { setupId: String(reissue.body.setupId) }, body: { otp: "432109" } },
    verified
  );
  const nextCode = "b".repeat(43);
  assert.equal(verified.statusCode, 200);
  assert.notEqual(organizations[0].organizationCodeHash, previousHash);
  assert.equal(organizations[0].organizationCodeHash.length, 64);
  assert.equal(organizations[0].organizationCodeAccessEnabled, true);
  assert.equal(organizations[0].organizationPasswordHash, "preserved-legacy-password-hash");
  assert.equal(organizations[0].pendingOrganizationCodeHash, undefined);
  assert.match(emails[3].message, new RegExp(nextCode));
  assert.equal(emails[2].to, setupBody.officialEmail);
  assert.equal(emails[3].to, setupBody.officialEmail);
  assert.equal(emails[3].actionUrl, "http://localhost:5173/organization-access");
  assert.equal(organizations[0].legacyOrganizationCodeHash, undefined);
  assert.equal(JSON.stringify(verified.body).includes(nextCode), false);
});
