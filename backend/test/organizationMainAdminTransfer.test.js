import assert from "node:assert/strict";
import test from "node:test";
import { createAdminPanelController } from "../src/controllers/adminPanel.controller.js";

const ids = {
  organization: "65a1234567890abcdef40001",
  currentAdmin: "65a1234567890abcdef40002",
  nextAdmin: "65a1234567890abcdef40003",
  owner: "65a1234567890abcdef40004",
};

const query = (value) => ({
  select() { return this; },
  session() { return this; },
  lean() { return Promise.resolve(value); },
});

const response = () => ({
  statusCode: 200,
  body: undefined,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const fakeMongoose = {
  isValidObjectId: (value) => /^[a-f\d]{24}$/i.test(String(value || "")),
  startSession: async () => ({
    withTransaction: async (operation) => operation(),
    endSession: async () => {},
  }),
};

test("main admin transfer updates assignments and writes an audit record transactionally", async () => {
  const organization = { _id: ids.organization, adminId: ids.currentAdmin };
  const nextOrganization = { ...organization, adminId: ids.nextAdmin };
  const auditEntries = [];
  const assignments = [];
  const roleUpdates = [];
  const notifications = [];
  const controller = createAdminPanelController({
    mongoose: fakeMongoose,
    OrganizationModel: {
      findById: () => query(organization),
      findOneAndUpdate: () => query(nextOrganization),
    },
    UserModel: {
      findById: (id) => query(
        String(id) === ids.currentAdmin
          ? { role: "organizationAdmin" }
          : { role: "passenger", organization: ids.organization, isActive: true }
      ),
      updateOne: async (filter, update) => {
        roleUpdates.push({ filter, update });
        return { matchedCount: 1 };
      },
    },
    MembershipModel: { findOne: () => query({ emailVerified: true, status: "active" }) },
    OrganizationAdminModel: {
      findOneAndUpdate: async (filter, update) => {
        assignments.push({ filter, update });
        return {};
      },
    },
    AuditLogModel: {
      create: async (entries) => auditEntries.push(...entries),
    },
    notifications: {
      notifyAfterCommit: async (entries) => notifications.push(...entries),
    },
  });
  const res = response();

  await controller.transferOrganizationMainAdmin({
    user: { _id: ids.owner, role: "superAdmin" },
    params: { organizationId: ids.organization },
    body: { adminId: ids.nextAdmin, reason: "Approved verified member transfer" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.organization.adminId, ids.nextAdmin);
  assert.equal(roleUpdates.length, 2);
  assert.equal(roleUpdates[0].update.$set.role, "organizationSubAdmin");
  assert.equal(roleUpdates[1].update.$set.role, "organizationAdmin");
  assert.equal(assignments.length, 2);
  assert.equal(assignments[0].update.$set.type, "sub");
  assert.equal(assignments[1].update.$set.type, "main");
  assert.equal(auditEntries.length, 1);
  assert.equal(auditEntries[0].admin, ids.owner);
  assert.equal(auditEntries[0].organization, ids.organization);
  assert.equal(auditEntries[0].action, "organization.main_admin.transfer");
  assert.equal(auditEntries[0].newStatus, ids.nextAdmin);
  assert.deepEqual(
    notifications.map((notification) => notification.recipient),
    [ids.nextAdmin, ids.currentAdmin]
  );
  assert.ok(notifications.every((notification) => notification.type === "account_security"));
});

test("main admin transfer rejects non-super-admins and invalid identifiers", async () => {
  let reads = 0;
  const controller = createAdminPanelController({
    mongoose: fakeMongoose,
    OrganizationModel: { findById: () => { reads += 1; return query(null); } },
  });
  const unauthorized = response();
  await controller.transferOrganizationMainAdmin({
    user: { role: "organizationAdmin" },
    params: { organizationId: ids.organization },
    body: { adminId: ids.nextAdmin, reason: "Valid reason" },
  }, unauthorized);
  const invalid = response();
  await controller.transferOrganizationMainAdmin({
    user: { role: "superAdmin" },
    params: { organizationId: "invalid" },
    body: { adminId: ids.nextAdmin, reason: "Valid reason" },
  }, invalid);

  assert.equal(unauthorized.statusCode, 403);
  assert.equal(invalid.statusCode, 400);
  assert.equal(reads, 0);
});

test("main admin transfer requires an active verified membership", async () => {
  const controller = createAdminPanelController({
    mongoose: fakeMongoose,
    OrganizationModel: {
      findById: () => query({ _id: ids.organization, adminId: ids.currentAdmin }),
    },
    UserModel: {
      findById: () => query({
        role: "passenger",
        organization: ids.organization,
        isActive: true,
      }),
    },
    MembershipModel: { findOne: () => query(null) },
  });
  const res = response();

  await controller.transferOrganizationMainAdmin({
    user: { _id: ids.owner, role: "superAdmin" },
    params: { organizationId: ids.organization },
    body: { adminId: ids.nextAdmin, reason: "Approved verified member transfer" },
  }, res);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /active, verified organization membership/);
});

test("organization profile edits cannot directly assign a main admin", async () => {
  let reads = 0;
  const controller = createAdminPanelController({
    mongoose: fakeMongoose,
    OrganizationModel: { findById: () => { reads += 1; return query(null); } },
  });
  const res = response();

  await controller.updateOrganization({
    user: { role: "superAdmin" },
    params: { organizationId: ids.organization },
    body: { adminId: ids.nextAdmin, reason: "Move admin assignment" },
  }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(reads, 0);
});

test("organization audit history filters by ID and respects organization-admin scope", async () => {
  let auditFilter;
  const controller = createAdminPanelController({
    mongoose: fakeMongoose,
    AuditLogModel: {
      find: (filter) => {
        auditFilter = filter;
        return {
          populate() { return this; },
          sort() { return this; },
          skip() { return this; },
          limit() { return this; },
          lean: async () => [],
        };
      },
      countDocuments: async () => 0,
    },
  });
  const ownerResponse = response();
  await controller.listAuditLogs({
    user: { role: "superAdmin" },
    query: { organizationId: ids.organization, entityType: "organization" },
  }, ownerResponse);

  const adminResponse = response();
  await controller.listAuditLogs({
    user: { role: "organizationAdmin", organization: ids.currentAdmin },
    query: { organizationId: ids.organization },
  }, adminResponse);

  assert.equal(ownerResponse.statusCode, 200);
  assert.deepEqual(auditFilter, {
    organization: ids.organization,
    entityType: "organization",
  });
  assert.equal(adminResponse.statusCode, 403);
});
