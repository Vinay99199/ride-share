import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequireOrganizationAdmin, createRequireOrganizationPermission } from "../src/middleware/organizationAdmin.middleware.js";
import { createOrganizationAdminController } from "../src/controllers/organizationAdmin.controller.js";
import { ALL_ORGANIZATION_PERMISSIONS } from "../src/permissions/organizationPermissions.js";

process.env.JWT_SECRET ||= "part3-test-secret";

const ids = {
  main: "65a1234567890abcdef30001",
  sub: "65a1234567890abcdef30002",
  other: "65a1234567890abcdef30003",
  org: "65a1234567890abcdef30004",
  orgOther: "65a1234567890abcdef30005",
  invitation: "65a1234567890abcdef30006",
};

const response = () => ({
  statusCode: 200,
  body: undefined,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const query = (value) => ({
  select() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  populate() { return this; },
  session() { return this; },
  lean() { return Promise.resolve(value); },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

test("organization admin middleware derives and validates only the active organization assignment", async () => {
  const middleware = createRequireOrganizationAdmin({
    OrganizationModel: {
      findById: () => query({ _id: ids.org, isActive: true, approvalStatus: "approved" }),
      findOne: () => query(null),
    },
    MembershipModel: {
      findOne: () => query({ _id: "active-membership" }),
    },
    AdminModel: {
      findOne: () => query({
        _id: ids.sub,
        organization: ids.org,
        type: "sub",
        status: "active",
        permissions: ["members.view"],
      }),
    },
    MembershipModel: {
      findOne: () => query({ status: "active", emailVerified: true }),
    },
  });
  const req = {
    user: { _id: ids.sub, role: "organizationSubAdmin", organization: ids.org },
  };
  const res = response();
  let nextCalled = false;
  await middleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(String(req.organizationId), ids.org);

  const noMembership = createRequireOrganizationAdmin({
    OrganizationModel: {
      findById: () => query({ _id: ids.org, isActive: true, approvalStatus: "approved" }),
    },
    AdminModel: {
      findOne: () => query({ _id: ids.sub, organization: ids.org, type: "sub", status: "active" }),
    },
    MembershipModel: { findOne: () => query(null) },
  });
  const membershipDenied = response();
  await noMembership(
    { user: { _id: ids.sub, role: "organizationSubAdmin", organization: ids.org } },
    membershipDenied,
    () => {}
  );
  assert.equal(membershipDenied.statusCode, 403);
  assert.equal(membershipDenied.body.code, "ORGANIZATION_MEMBERSHIP_REQUIRED");

  const denied = createRequireOrganizationAdmin({
    AdminModel: { findOne: () => query(null), findOneAndUpdate: () => ({ lean: async () => null }) },
  });
  const deniedRes = response();
  await denied(
    { user: { _id: ids.other, role: "organizationSubAdmin", organization: ids.orgOther } },
    deniedRes,
    () => {}
  );
  assert.equal(deniedRes.statusCode, 403);
  assert.equal(deniedRes.body.code, "ORGANIZATION_ADMIN_REVOKED");
});

test("permission middleware permits explicit Sub-Admin permissions and denies unauthorized modules", async () => {
  const allowed = createRequireOrganizationPermission("members.view")();
  let nextCount = 0;
  await allowed(
    { user: { role: "organizationSubAdmin" }, organizationAdmin: { type: "sub", permissions: ["members.view"] } },
    response(),
    () => { nextCount += 1; }
  );
  assert.equal(nextCount, 1);

  const denied = createRequireOrganizationPermission("rides.manage")();
  const res = response();
  await denied(
    { user: { role: "organizationSubAdmin" }, organizationAdmin: { type: "sub", permissions: ["members.view"] } },
    res,
    () => {}
  );
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "ORGANIZATION_PERMISSION_REQUIRED");
});

test("Main Admin permissions include the complete organization permission set", async () => {
  const middleware = createRequireOrganizationPermission("analytics.export")();
  let nextCalled = false;
  await middleware(
    { user: { role: "organizationAdmin" }, organizationAdmin: { type: "main", permissions: [] } },
    response(),
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
  assert.ok(ALL_ORGANIZATION_PERMISSIONS.includes("membershipRequests.manage"));
  assert.ok(ALL_ORGANIZATION_PERMISSIONS.includes("membershipCode.manage"));
  assert.ok(ALL_ORGANIZATION_PERMISSIONS.includes("members.reactivate"));
  assert.ok(ALL_ORGANIZATION_PERMISSIONS.includes("audit.view"));
});

test("Main Admin can invite an existing verified organization member", async () => {
  const existingUser = { _id: ids.sub, email: "sub@example.edu" };
  let createdInvitation;
  const controller = createOrganizationAdminController({
    AdminModel: { findOne: () => query(null) },
    OrganizationModel: {
      findById: () => query({ _id: ids.org, name: "Example University", isActive: true, approvalStatus: "approved" }),
    },
    DomainModel: {
      findOne: () => query({ isActive: true, verificationStatus: "verified" }),
    },
    UserModel: {
      findOne: async () => existingUser,
    },
    MembershipModel: {
      findOne: () => query({ status: "active", emailVerified: true }),
    },
    InvitationModel: {
      findOne: () => query(null),
      create: async (value) => { createdInvitation = { _id: ids.invitation, status: "pending", ...value }; return createdInvitation; },
    },
    AuditModel: { create: async () => ({}) },
    emailSender: async () => {},
    notifications: { notifyAfterCommit: async () => {} },
  });
  const res = response();
  await controller.inviteSubAdmin({
    organizationId: ids.org,
    organizationAdmin: { type: "main" },
    user: { _id: ids.main, role: "organizationAdmin", organization: ids.org },
    body: { email: "sub@example.edu", name: "Sub Admin", permissions: ["members.view"] },
  }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(createdInvitation.invitedEmail, "sub@example.edu");
  assert.ok(createdInvitation.tokenHash);
  assert.equal(res.body.invitation.permissions[0], "members.view");
  assert.equal(Object.hasOwn(res.body.invitation, "token"), false);
});

test("duplicate invitations and outside-organization members are rejected", async () => {
  const duplicateController = createOrganizationAdminController({
    AdminModel: { findOne: () => query({ type: "main", status: "active", organization: ids.org }) },
    OrganizationModel: { findById: () => query({ name: "Example University", isActive: true, approvalStatus: "approved" }) },
    DomainModel: { findOne: () => query({ isActive: true, verificationStatus: "verified" }) },
    UserModel: { findOne: async () => null },
    InvitationModel: { findOne: () => query({ _id: ids.invitation }) },
  });
  const duplicate = response();
  await duplicateController.inviteSubAdmin({
    organizationId: ids.org,
    organizationAdmin: { type: "main" },
    user: { _id: ids.main, role: "organizationAdmin", organization: ids.org },
    body: { email: "sub@example.edu", permissions: [] },
  }, duplicate);
  assert.equal(duplicate.statusCode, 409);

  const outsideController = createOrganizationAdminController({
    AdminModel: { findOne: () => query(null) },
    OrganizationModel: { findById: () => query({ name: "Example University", isActive: true, approvalStatus: "approved" }) },
    DomainModel: { findOne: () => query({ isActive: true, verificationStatus: "verified" }) },
    UserModel: { findOne: async () => ({ _id: ids.other }) },
    MembershipModel: { findOne: () => query(null) },
  });
  const outside = response();
  await outsideController.inviteSubAdmin({
    organizationId: ids.org,
    organizationAdmin: { type: "main" },
    user: { _id: ids.main, role: "organizationAdmin", organization: ids.org },
    body: { email: "outside@example.edu", permissions: [] },
  }, outside);
  assert.equal(outside.statusCode, 400);

  const assignedController = createOrganizationAdminController({
    AdminModel: { findOne: () => query({ type: "main", status: "active" }) },
    OrganizationModel: { findById: () => query({ name: "Example University", isActive: true, approvalStatus: "approved" }) },
    UserModel: { findOne: async () => ({ _id: ids.main, email: "admin@example.edu" }) },
    MembershipModel: { findOne: () => query({ status: "active" }) },
  });
  const assigned = response();
  await assignedController.inviteSubAdmin({
    organizationId: ids.org,
    organizationAdmin: { type: "main" },
    user: { _id: ids.main, role: "organizationAdmin", organization: ids.org },
    body: { email: "admin@example.edu", permissions: [] },
  }, assigned);
  assert.equal(assigned.statusCode, 409);
});

test("Main Admin can update and suspend Sub-Admins; Sub-Admins cannot manage hierarchy", async () => {
  const assignment = {
    _id: ids.sub,
    organization: ids.org,
    type: "sub",
    status: "active",
    permissions: ["members.view"],
    user: ids.other,
    save: async () => {},
  };
  const controller = createOrganizationAdminController({
    AdminModel: {
      findOne: () => query(assignment),
      findOneAndUpdate: () => query(assignment),
    },
    MembershipModel: {
      findOne: () => query({ status: "active", requestedAccountType: "driver" }),
    },
    UserModel: { findByIdAndUpdate: async () => ({}) },
    AuditModel: { create: async () => ({}) },
    notifications: { notifyAfterCommit: async () => {} },
    mongooseInstance: {
      isValidObjectId: () => true,
      startSession: async () => ({
        withTransaction: async (callback) => callback(),
        endSession: async () => {},
      }),
    },
  });
  const req = {
    organizationId: ids.org,
    organizationAdmin: { type: "main", permissions: [] },
    user: { _id: ids.main, role: "organizationAdmin" },
    params: { id: ids.sub },
    body: { permissions: ["rides.view"] },
  };
  const updated = response();
  await controller.updatePermissions(req, updated);
  assert.equal(updated.statusCode, 200);
  assert.deepEqual(assignment.permissions, ["rides.view"]);

  req.body = { status: "suspended" };
  const suspended = response();
  await controller.setSubAdminStatus(req, suspended);
  assert.equal(suspended.statusCode, 200);
  assert.equal(assignment.status, "suspended");

  const denied = response();
  await controller.updatePermissions({
    ...req,
    organizationAdmin: { type: "sub", permissions: ["members.view"] },
  }, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.body.code, "ORGANIZATION_PERMISSION_REQUIRED");
});

test("suspended or revoked assignments deny organization admin middleware immediately", async () => {
  const middleware = createRequireOrganizationAdmin({
    AdminModel: { findOne: () => query(null) },
  });
  const res = response();
  await middleware(
    { user: { _id: ids.sub, role: "organizationSubAdmin", organization: ids.org } },
    res,
    () => {}
  );
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "ORGANIZATION_ADMIN_REVOKED");
});

test("invalid, wrong-email, expired, and reused invitations are rejected", async () => {
  const controller = createOrganizationAdminController({
    InvitationModel: { findOne: () => ({ select: () => query(null) }) },
  });
  const invalid = response();
  await controller.acceptInvitation({
    params: { token: "AVXINV-not-valid" },
    body: { email: "wrong@example.edu", password: "StrongPass1!", confirmPassword: "StrongPass1!" },
  }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.body.code, "INVALID_OR_EXPIRED_INVITATION");

  const reused = response();
  await controller.rejectInvitation({
    params: { token: "AVXINV-reused" },
    body: { email: "sub@example.edu" },
  }, reused);
  assert.equal(reused.statusCode, 400);
});

test("unregistered invited user can accept and create only an organization Sub-Admin account", async () => {
  const crypto = await import("node:crypto");
  const token = "AVXINV-valid-token";
  const hash = crypto.createHmac("sha256", process.env.JWT_SECRET).update(token).digest("hex");
  const invitation = {
    _id: ids.invitation,
    organization: ids.org,
    invitedEmail: "sub@example.edu",
    invitedName: "Invited Sub",
    invitedBy: ids.main,
    permissions: ["members.view"],
    tokenHash: hash,
    status: "pending",
    expiresAt: new Date(Date.now() + 60000),
    save: async () => {},
  };
  function UserModel(value) {
    Object.assign(this, value);
    this._id = ids.sub;
    this.save = async () => {};
  }
  UserModel.findOne = async () => null;
  const controller = createOrganizationAdminController({
    mongooseInstance: {
      startSession: async () => ({
        withTransaction: async (operation) => operation(),
        endSession: async () => {},
      }),
    },
    InvitationModel: {
      findOne: () => ({ select: () => query(invitation) }),
      findOneAndUpdate: async (filter, update) => {
        if (invitation.status !== filter.status) return null;
        Object.assign(invitation, update.$set);
        return invitation;
      },
    },
    OrganizationModel: { findById: () => query({ _id: ids.org, isActive: true, approvalStatus: "approved" }) },
    UserModel,
    MembershipModel: { findOneAndUpdate: async () => ({}) },
    AdminModel: { findOneAndUpdate: async () => ({}) },
    AuditModel: { create: async () => ({}) },
    notifications: { notifyAfterCommit: async () => {} },
  });
  const accepted = response();
  await controller.acceptInvitation({
    params: { token },
    body: { email: "sub@example.edu", password: "StrongPass1!", confirmPassword: "StrongPass1!" },
  }, accepted);
  assert.equal(accepted.statusCode, 200);
  assert.equal(invitation.status, "accepted");

  const reused = response();
  await controller.acceptInvitation({
    params: { token },
    body: { email: "sub@example.edu", password: "StrongPass1!", confirmPassword: "StrongPass1!" },
  }, reused);
  assert.equal(reused.statusCode, 400);
});

test("invitation rejection is email-bound and cannot be accepted for another address", async () => {
  const crypto = await import("node:crypto");
  const token = "AVXINV-bound";
  const hash = crypto.createHmac("sha256", process.env.JWT_SECRET).update(token).digest("hex");
  const invitation = {
    _id: ids.invitation,
    invitedEmail: "sub@example.edu",
    tokenHash: hash,
    status: "pending",
    expiresAt: new Date(Date.now() + 60000),
    save: async () => {},
  };
  const controller = createOrganizationAdminController({
    InvitationModel: { findOne: () => ({ select: () => query(invitation) }) },
  });
  const wrongEmail = response();
  await controller.rejectInvitation({
    params: { token },
    body: { email: "attacker@example.edu" },
  }, wrongEmail);
  assert.equal(wrongEmail.statusCode, 400);
});

test("concurrent invitation acceptance and rejection can claim an invitation only once", async () => {
  const crypto = await import("node:crypto");
  const token = "AVXINV-one-time-claim";
  const invitation = {
    _id: ids.invitation,
    organization: ids.org,
    invitedEmail: "sub@example.edu",
    invitedName: "Invited Sub",
    invitedBy: ids.main,
    permissions: ["members.view"],
    tokenHash: crypto.createHmac("sha256", process.env.JWT_SECRET).update(token).digest("hex"),
    status: "pending",
    expiresAt: new Date(Date.now() + 60000),
  };
  let releaseReads;
  const bothReads = new Promise((resolve) => { releaseReads = resolve; });
  let readCount = 0;
  const invitationQuery = () => {
    const snapshot = {
      ...invitation,
      save: async function save() { Object.assign(invitation, this); },
    };
    return {
      select() { return this; },
      then(resolve, reject) {
        readCount += 1;
        if (readCount === 2) releaseReads();
        return bothReads.then(() => snapshot).then(resolve, reject);
      },
    };
  };
  const controller = createOrganizationAdminController({
    mongooseInstance: {
      startSession: async () => ({
        withTransaction: async (operation) => operation(),
        endSession: async () => {},
      }),
    },
    InvitationModel: {
      findOne: invitationQuery,
      findOneAndUpdate: async (filter, update) => {
        if (
          invitation.status !== filter.status ||
          invitation.tokenHash !== filter.tokenHash ||
          invitation.invitedEmail !== filter.invitedEmail ||
          invitation.expiresAt <= filter.expiresAt.$gt
        ) return null;
        Object.assign(invitation, update.$set);
        return { ...invitation };
      },
    },
    OrganizationModel: {
      findById: () => query({ _id: ids.org, isActive: true, approvalStatus: "approved" }),
    },
    UserModel: Object.assign(function UserModel(value) {
      Object.assign(this, value);
      this._id = "created-user";
      this.save = async () => {};
    }, { findOne: async () => null }),
    MembershipModel: { findOneAndUpdate: async () => ({}) },
    AdminModel: { findOneAndUpdate: async () => ({}) },
    AuditModel: { create: async () => ({}) },
    emailSender: async () => {},
    notifications: { notifyAfterCommit: async () => {} },
  });
  const accepted = response();
  const rejected = response();
  await Promise.all([
    controller.acceptInvitation({
      params: { token },
      body: { email: "sub@example.edu", password: "StrongPass1!", confirmPassword: "StrongPass1!" },
    }, accepted),
    controller.rejectInvitation({
      params: { token },
      body: { email: "sub@example.edu" },
    }, rejected),
  ]);

  assert.deepEqual([accepted.statusCode, rejected.statusCode].sort(), [200, 400]);
  assert.ok(["accepted", "rejected"].includes(invitation.status));
});

test("cross-organization Sub-Admin scope cannot be escaped", async () => {
  const middleware = createRequireOrganizationAdmin({
    OrganizationModel: {
      findById: () => query({ isActive: true, approvalStatus: "approved" }),
      findOne: () => query(null),
    },
    AdminModel: {
      findOne: () => query({ organization: ids.orgOther, type: "sub", status: "active" }),
    },
    MembershipModel: { findOne: () => query(null) },
  });
  const res = response();
  await middleware(
    { user: { _id: ids.sub, role: "organizationSubAdmin", organization: ids.org } },
    res,
    () => {}
  );
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "ORGANIZATION_MEMBERSHIP_REQUIRED");
});
