import assert from "node:assert/strict";
import test from "node:test";
import { createOrganizationMembershipController } from "../src/controllers/organizationMembership.controller.js";

const ids = {
  user: "65a1234567890abcdef50001",
  admin: "65a1234567890abcdef50002",
  organization: "65a1234567890abcdef50003",
  membership: "65a1234567890abcdef50004",
};

const response = () => ({
  statusCode: 200,
  body: undefined,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const query = (value) => ({
  select() { return this; },
  session() { return this; },
  populate() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  lean() { return Promise.resolve(value); },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

const transactionMongoose = {
  isValidObjectId: () => true,
  startSession: async () => ({
    withTransaction: async (callback) => callback(),
    endSession: async () => {},
  }),
};

test("membership code validation returns organization preview without exposing its hash", async () => {
  const organization = {
    _id: ids.organization,
    name: "Example College",
    membershipCodeHash: "private-hash",
  };
  let selectedFields = "";
  let queryFilter;
  const controller = createOrganizationMembershipController({
    OrganizationModel: {
      findOne: (filter) => {
        queryFilter = filter;
        return {
          select(fields) {
            selectedFields = fields;
            return this;
          },
          lean: async () => organization,
        };
      },
    },
    hashCode: (code) => `hash:${code.trim().toUpperCase()}`,
  });
  const res = response();
  await controller.validateCode({ body: { code: " avm-example-code " } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(queryFilter.membershipCodeHash, "hash:AVM-EXAMPLE-CODE");
  assert.doesNotMatch(selectedFields, /membershipCodeHash/);
});

test("invalid organization membership codes are rejected without revealing organizations", async () => {
  const controller = createOrganizationMembershipController({
    OrganizationModel: { findOne: () => query(null) },
    hashCode: (code) => `hash:${code}`,
  });
  const res = response();
  await controller.validateCode({ body: { code: "AVM-NOT-A-VALID-CODE" } }, res);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.organization, undefined);
});

test("personal-email users can request membership once without being auto-linked", async () => {
  const organization = { _id: ids.organization, name: "Example College" };
  const user = {
    _id: ids.user,
    name: "Passenger",
    email: "passenger@gmail.com",
    role: "passenger",
    isEmailVerified: true,
    isActive: true,
    organization: null,
    save: async () => {},
  };
  const records = [];
  const MembershipModel = {
    findOne: (filter) => query(records.find((item) =>
      String(item.user) === String(filter.user) &&
      (!filter.organization || String(item.organization) === String(filter.organization)) &&
      (!filter.status || item.status === filter.status)
    ) || null),
    create: async (entries) => {
      const created = entries.map((entry) => ({
        ...entry,
        _id: ids.membership,
        save: async () => {},
      }));
      records.push(...created);
      return created;
    },
  };
  const controller = createOrganizationMembershipController({
    mongooseInstance: transactionMongoose,
    OrganizationModel: {
      findOne: (filter) => query(
        filter.membershipCodeHash === "hash:AVM-VALID-MEMBERSHIP-CODE"
          ? organization
          : null
      ),
    },
    MembershipModel,
    UserModel: { findById: () => query(user) },
    AuditModel: { create: async (entries) => entries.map((entry) => entry) },
    hashCode: (code) => `hash:${code.trim().toUpperCase()}`,
  });
  const req = {
    user,
    body: { code: "avm-valid-membership-code" },
  };
  const first = response();
  await controller.requestMembership(req, first);
  assert.equal(first.statusCode, 201);
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "pending");
  assert.equal(records[0].requestedAccountType, "passenger");
  assert.equal(user.organization, null);
  assert.equal(user.organizationMembershipStatus, "pending");

  const duplicate = response();
  await controller.requestMembership(req, duplicate);
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.body.code, "MEMBERSHIP_REQUEST_PENDING");
  assert.equal(records.length, 1);
});

test("membership decisions are scoped to the authenticated organization", async () => {
  let membershipFilter;
  const controller = createOrganizationMembershipController({
    mongooseInstance: transactionMongoose,
    MembershipModel: {
      findOne: (filter) => {
        membershipFilter = filter;
        return query(null);
      },
    },
  });
  const res = response();
  await controller.decideRequest({
    organizationId: ids.organization,
    user: { _id: ids.admin },
    params: { membershipId: ids.membership },
    body: { decision: "approve" },
  }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(membershipFilter.organization, ids.organization);
  assert.equal(membershipFilter.status, "pending");
});

test("membership approval activates the organization link and notifies the applicant", async () => {
  const organization = { _id: ids.organization, name: "Example College" };
  const membership = {
    _id: ids.membership,
    user: ids.user,
    organization: ids.organization,
    status: "pending",
    save: async () => {},
  };
  const user = {
    _id: ids.user,
    email: "passenger@gmail.com",
    role: "passenger",
    isActive: true,
    organization: null,
    save: async () => {},
  };
  let notification;
  const controller = createOrganizationMembershipController({
    mongooseInstance: transactionMongoose,
    OrganizationModel: {
      findOne: () => query(organization),
    },
    MembershipModel: {
      findOne: (filter) => query(filter.status === "active" ? null : membership),
    },
    UserModel: { findById: () => query(user) },
    AuditModel: {
      create: async (entries) => entries.map((entry) => ({ ...entry, _id: "audit-1" })),
    },
    notifications: {
      notifyAfterCommit: async (items) => { notification = items[0]; },
    },
  });
  const res = response();
  await controller.decideRequest({
    organizationId: ids.organization,
    user: { _id: ids.admin },
    params: { membershipId: ids.membership },
    body: { decision: "approve" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(membership.status, "active");
  assert.equal(user.organization, ids.organization);
  assert.equal(user.organizationMembershipStatus, "active");
  assert.equal(notification.recipient, ids.user);
});

test("membership rejection keeps the user unlinked and stores the reason", async () => {
  const membership = {
    _id: ids.membership,
    user: ids.user,
    organization: ids.organization,
    status: "pending",
    save: async () => {},
  };
  const user = {
    _id: ids.user,
    role: "driver",
    isActive: true,
    organization: null,
    save: async () => {},
  };
  const controller = createOrganizationMembershipController({
    mongooseInstance: transactionMongoose,
    OrganizationModel: {
      findOne: () => query({ _id: ids.organization, name: "Example College" }),
    },
    MembershipModel: {
      findOne: (filter) => query(filter.status === "active" ? null : membership),
    },
    UserModel: { findById: () => query(user) },
    AuditModel: { create: async (entries) => entries },
    notifications: { notifyAfterCommit: async () => {} },
  });
  const res = response();
  await controller.decideRequest({
    organizationId: ids.organization,
    user: { _id: ids.admin },
    params: { membershipId: ids.membership },
    body: { decision: "reject", reason: "Application details could not be verified." },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(membership.status, "rejected");
  assert.equal(membership.rejectionReason, "Application details could not be verified.");
  assert.equal(user.organization, null);
  assert.equal(user.organizationMembershipStatus, "rejected");
});

test("membership code rotation stores only its hash and reveals plaintext in the immediate response", async () => {
  let update;
  let audited;
  let activeHash = "hash:AVM-OLD-MEMBERSHIP-CODE";
  const organization = { _id: ids.organization, name: "Example College" };
  const controller = createOrganizationMembershipController({
    mongooseInstance: transactionMongoose,
    OrganizationModel: {
      findOne: (filter) => query(filter.membershipCodeHash === activeHash ? organization : null),
      findOneAndUpdate: (filter, change) => {
        update = { filter, change };
        activeHash = change.$set.membershipCodeHash;
        return query(organization);
      },
    },
    AuditModel: {
      create: async (entries) => {
        audited = entries[0];
        return [audited];
      },
    },
    codeGenerator: () => "AVM-ONE-TIME-PLAINTEXT",
    hashCode: (code) => `hash:${code.length}`,
  });
  const res = response();
  await controller.rotateCode({
    organizationId: ids.organization,
    organizationAdmin: { type: "main" },
    user: { _id: ids.admin },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(update.change.$set.membershipCodeHash, "hash:22");
  assert.equal(JSON.stringify(update.change).includes("AVM-ONE-TIME-PLAINTEXT"), false);
  assert.equal(res.body.membershipCode, "AVM-ONE-TIME-PLAINTEXT");
  assert.equal(audited.fieldsChanged.includes("membershipCodeHash"), true);

  const previousCode = response();
  await controller.validateCode({ body: { code: "AVM-OLD-MEMBERSHIP-CODE" } }, previousCode);
  assert.equal(previousCode.statusCode, 404);
});
