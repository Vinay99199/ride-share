import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import User from "../src/models/User.js";
import { createAdminPanelController } from "../src/controllers/adminPanel.controller.js";
import { createIdentityVerificationController } from "../src/controllers/identityVerification.controller.js";

const ownerId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const organizationId = new mongoose.Types.ObjectId();

const response = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const query = (resolve) => ({
  select() { return this; },
  populate() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  session() { return this; },
  lean() { return Promise.resolve(resolve()); },
  then(onFulfilled, onRejected) {
    return Promise.resolve(resolve()).then(onFulfilled, onRejected);
  },
});

const getPath = (record, path) =>
  path.split(".").reduce((value, key) => value?.[key], record);

const matches = (record, filter) =>
  Object.entries(filter).every(([key, expected]) => {
    if (key === "$or") return expected.some((clause) => matches(record, clause));
    if (key === "$and") return expected.every((clause) => matches(record, clause));
    const actual = getPath(record, key);
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      if ("$exists" in expected) return (actual !== undefined) === expected.$exists;
      return String(actual) === String(expected);
    }
    return String(actual) === String(expected);
  });

test("organization admins start not submitted, then submitted identity appears and reviews stay in sync", async () => {
  const schemaUser = new User({
    name: "Main Admin",
    email: "admin@example.edu",
    phone: "555-0101",
    password: "already-hashed",
    role: "organizationAdmin",
    organization: organizationId,
  });
  assert.equal(schemaUser.verificationStatus, "not_submitted");

  const user = {
    _id: adminId,
    name: "Main Admin",
    email: "admin@example.edu",
    phone: "555-0101",
    role: "organizationAdmin",
    organization: organizationId,
    verificationStatus: "pending",
    organizationMembershipStatus: "active",
  };
  const UserModel = {
    findById: () => query(() => user),
    findOneAndUpdate: (filter, update) => {
      assert.equal(matches(user, filter), true);
      for (const [path, value] of Object.entries(update.$set || {})) {
        const segments = path.split(".");
        const field = segments.pop();
        const parent = segments.reduce((current, segment) => {
          current[segment] ||= {};
          return current[segment];
        }, user);
        parent[field] = value;
      }
      return query(() => user);
    },
    find: (filter) => query(() => [user].filter((item) => matches(item, filter))),
    countDocuments: async (filter) =>
      [user].filter((item) => matches(item, filter)).length,
  };
  const identityController = createIdentityVerificationController({
    UserModel,
    platformOwnerRecipients: async () => [{ _id: ownerId }],
    notifications: { notifyAfterCommit: async () => {} },
    logger: { error() {} },
  });
  const adminPanel = createAdminPanelController({
    UserModel,
    MembershipModel: { find: () => query(() => []) },
    logger: { error() {} },
  });

  const notSubmitted = response();
  await adminPanel.listUsers(
    {
      user: { _id: ownerId, role: "superAdmin" },
      query: { role: "organizationAdmin", verificationStatus: "not_submitted" },
    },
    notSubmitted
  );
  assert.equal(notSubmitted.body.users.length, 1);
  assert.equal(notSubmitted.body.users[0].verificationStatus, "not_submitted");

  const emptyPendingQueue = response();
  await identityController.listPendingVerifications(
    { user: { _id: ownerId, role: "superAdmin" } },
    emptyPendingQueue
  );
  assert.equal(emptyPendingQueue.body.count, 0);

  const submitted = response();
  await identityController.submitVerification(
    {
      user: { _id: adminId, role: "organizationAdmin" },
      body: {
        legalName: "Main Admin",
        documentType: "national_id",
        documentLast4: "T123",
      },
    },
    submitted
  );
  assert.equal(submitted.statusCode, 201);
  assert.equal(user.verificationStatus, "pending");
  assert.ok(user.identityVerification.submittedAt);
  assert.equal(user.organizationMembershipStatus, "active");

  const pendingQueue = response();
  await identityController.listPendingVerifications(
    { user: { _id: ownerId, role: "superAdmin" } },
    pendingQueue
  );
  assert.equal(pendingQueue.body.count, 1);
  assert.equal(String(pendingQueue.body.verifications[0].id), String(adminId));

  const pendingUsers = response();
  await adminPanel.listUsers(
    {
      user: { _id: ownerId, role: "superAdmin" },
      query: { role: "organizationAdmin", verificationStatus: "pending" },
    },
    pendingUsers
  );
  assert.equal(pendingUsers.body.users.length, 1);
  assert.equal(pendingUsers.body.users[0].verificationStatus, "pending");

  const auditRecords = [];
  const reviewController = createIdentityVerificationController({
    mongoose: {
      startSession: async () => ({
        withTransaction: async (operation) => operation(),
        endSession: async () => {},
      }),
    },
    UserModel,
    AuditLogModel: { create: async (records) => auditRecords.push(...records) },
    notifications: { notifyAfterCommit: async () => {} },
    logger: { error() {} },
  });
  const rejected = response();
  await reviewController.reviewVerification(
    {
      user: { _id: ownerId, role: "superAdmin" },
      params: { verificationId: String(adminId) },
      body: { status: "rejected", rejectionReason: "Details need correction." },
    },
    rejected
  );
  assert.equal(rejected.statusCode, 200);
  assert.equal(user.verificationStatus, "rejected");
  assert.equal(user.identityVerification.rejectionReason, "Details need correction.");
  assert.ok(user.identityVerification.reviewedAt);
  assert.equal(auditRecords.length, 1);
  assert.equal(user.organizationMembershipStatus, "active");

  const resubmitted = response();
  await identityController.submitVerification(
    {
      user: { _id: adminId, role: "organizationAdmin" },
      body: {
        legalName: "Main Admin",
        documentType: "national_id",
        documentLast4: "T123",
      },
    },
    resubmitted
  );
  assert.equal(resubmitted.statusCode, 201);
  assert.equal(user.verificationStatus, "pending");

  const approved = response();
  await reviewController.reviewVerification(
    {
      user: { _id: ownerId, role: "superAdmin" },
      params: { verificationId: String(adminId) },
      body: { status: "verified" },
    },
    approved
  );
  assert.equal(approved.statusCode, 200);
  assert.equal(user.verificationStatus, "verified");
  assert.equal(user.identityVerification.rejectionReason, null);
  assert.equal(auditRecords.length, 2);
  assert.equal(user.organizationMembershipStatus, "active");
});
