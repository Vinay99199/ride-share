import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import { createOrganizationDashboardController } from "../src/controllers/organizationDashboard.controller.js";
import { createRequireOrganizationPermission } from "../src/middleware/organizationAdmin.middleware.js";

const ids = {
  org: "65a1234567890abcdef40001",
  otherOrg: "65a1234567890abcdef40002",
  member: "65a1234567890abcdef40003",
  ride: "65a1234567890abcdef40004",
  booking: "65a1234567890abcdef40005",
  admin: "65a1234567890abcdef40006",
};

const response = () => ({
  statusCode: 200,
  body: undefined,
  headers: {},
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  send(body) { this.body = body; return this; },
  setHeader(name, value) { this.headers[name] = value; return this; },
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

test("organization overview returns real scoped statistics", async () => {
  const controller = createOrganizationDashboardController({
    OrganizationModel: { findById: () => query({ _id: ids.org, name: "Example University", type: "university", verifiedDomains: ["example.edu"], isActive: true, approvalStatus: "approved" }) },
    MembershipModel: {
      find: () => query([{ user: ids.member }]),
      countDocuments: async (filter) => filter.status === "active" ? 1 : filter.status === "pending" ? 0 : 2,
    },
    AdminModel: {
      countDocuments: async () => 1,
      findOne: () => query({ user: { name: "Main Admin", email: "admin@example.edu" } }),
    },
    DriverApplicationModel: { find: () => query([{ user: ids.member, status: "approved" }]) },
    RideModel: {
      countDocuments: async () => 0,
      find: () => query([{ _id: ids.ride, driver: ids.member, status: "scheduled" }]),
    },
    BookingModel: { countDocuments: async () => 3 },
    ReportModel: { countDocuments: async () => 2 },
  });
  const res = response();
  await controller.overview({ organizationId: ids.org, user: { _id: ids.admin } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.organization.name, "Example University");
  assert.equal(res.body.statistics.activeSubAdmins, 1);
  assert.equal(res.body.statistics.totalBookings, 3);
});

test("member listing applies organization membership scope and filters", async () => {
  const controller = createOrganizationDashboardController({
    MembershipModel: {
      find: () => query([{ user: ids.member, organization: ids.org, status: "active", emailVerified: true }]),
    },
    UserModel: {
      find: () => query([{ _id: ids.member, name: "Member", email: "member@example.edu", role: "passenger", isActive: true }]),
      countDocuments: async () => 1,
    },
  });
  const res = response();
  await controller.members({
    organizationId: ids.org,
    query: { page: "1", limit: "20", status: "active" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.members.length, 1);
  assert.equal(res.body.members[0].membership.status, "active");
});

test("member details reject users outside the organization", async () => {
  const controller = createOrganizationDashboardController({
    MembershipModel: { findOne: () => query(null) },
  });
  const res = response();
  await controller.memberDetails({
    organizationId: ids.org,
    params: { memberId: ids.member },
  }, res);
  assert.equal(res.statusCode, 404);
});

test("membership suspension creates an audit log and notifies only the member", async () => {
  const membership = {
    _id: "membership-1",
    user: ids.member,
    status: "active",
    emailVerified: false,
    save: async () => {},
  };
  const memberUser = {
    _id: ids.member,
    organization: ids.org,
    save: async () => {},
  };
  let notification;
  let auditRecord;
  const controller = createOrganizationDashboardController({
    MembershipModel: {
      findOne: (filter) => {
        assert.equal(filter.organization, ids.org);
        assert.equal(filter.user, ids.member);
        return query(membership);
      },
    },
    UserModel: {
      findById: () => query(memberUser),
    },
    AuditModel: {
      create: async (record) => {
        auditRecord = record;
        return [{ _id: "audit-1" }];
      },
    },
    mongooseInstance: {
      isValidObjectId: () => true,
      startSession: async () => ({
        withTransaction: async (callback) => callback(),
        endSession: async () => {},
      }),
    },
    notifications: {
      notifyAfterCommit: async (items) => { notification = items[0]; },
    },
  });
  const res = response();
  await controller.updateMemberMembership({
    organizationId: ids.org,
    user: { _id: ids.admin, role: "organizationAdmin" },
    params: { memberId: ids.member },
    body: { status: "suspended" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(auditRecord[0].newStatus, "suspended");
  assert.equal(notification.recipient, ids.member);
  assert.equal(notification.eventKey, "organization-membership:audit-1:suspended");
});

test("suspending a Sub-Admin membership preserves the account and removes organization admin access", async () => {
  const membership = {
    _id: "membership-subadmin",
    user: ids.member,
    status: "active",
    requestedAccountType: "driver",
    save: async () => {},
  };
  const user = {
    _id: ids.member,
    role: "organizationSubAdmin",
    organization: ids.org,
    save: async () => {},
  };
  const assignment = {
    _id: "sub-admin-assignment",
    user: ids.member,
    baseRole: undefined,
    status: "active",
    save: async () => {},
  };
  const controller = createOrganizationDashboardController({
    MembershipModel: { findOne: () => query(membership) },
    UserModel: { findById: () => query(user) },
    AdminModel: { findOne: () => query(assignment) },
    AuditModel: { create: async (entries) => entries.map((entry) => entry) },
    mongooseInstance: {
      isValidObjectId: () => true,
      startSession: async () => ({
        withTransaction: async (callback) => callback(),
        endSession: async () => {},
      }),
    },
    notifications: { notifyAfterCommit: async () => {} },
  });
  const res = response();
  await controller.updateMemberMembership({
    organizationId: ids.org,
    user: { _id: ids.admin, role: "organizationAdmin" },
    params: { memberId: ids.member },
    body: { status: "suspended" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(user.role, "driver");
  assert.equal(user.organization, undefined);
  assert.equal(user.isActive, undefined);
  assert.equal(membership.status, "suspended");
  assert.equal(assignment.status, "suspended");
  assert.equal(assignment.baseRole, "driver");
});

test("ride details cannot cross organization boundaries", async () => {
  const controller = createOrganizationDashboardController({
    MembershipModel: { find: () => query([{ user: ids.member }]) },
    RideModel: {
      findById: () => query({ _id: ids.ride, driver: ids.member }),
    },
    BookingModel: { find: () => query([]) },
  });
  const res = response();
  await controller.rideDetails({
    organizationId: ids.org,
    params: { rideId: ids.ride },
  }, res);
  assert.equal(res.statusCode, 200);

  const deniedController = createOrganizationDashboardController({
    MembershipModel: { find: () => query([{ user: ids.member }]) },
    RideModel: {
      findById: () => query({ _id: ids.ride, driver: "65a1234567890abcdef49999" }),
    },
    BookingModel: { find: () => query([]) },
  });
  const denied = response();
  await deniedController.rideDetails({
    organizationId: ids.org,
    params: { rideId: ids.ride },
  }, denied);
  assert.equal(denied.statusCode, 404);
});

test("organization settings reject identity fields and update only display settings", async () => {
  const organization = { _id: ids.org, name: "Example University", shortName: "", save: async () => {} };
  const controller = createOrganizationDashboardController({
    OrganizationModel: { findById: async () => organization },
    AuditModel: { create: async () => ({}) },
  });
  const rejected = response();
  await controller.updateSettings({
    organizationId: ids.org,
    user: { _id: ids.admin },
    body: { name: "Different Name" },
  }, rejected);
  assert.equal(rejected.statusCode, 400);

  const logoRejected = response();
  await controller.updateSettings({
    organizationId: ids.org,
    user: { _id: ids.admin },
    body: { logoUrl: "https://example.com/untrusted-logo.png" },
  }, logoRejected);
  assert.equal(logoRejected.statusCode, 400);

  const updated = response();
  await controller.updateSettings({
    organizationId: ids.org,
    user: { _id: ids.admin },
    body: { shortName: "Example", supportEmail: "support@example.edu" },
  }, updated);
  assert.equal(updated.statusCode, 200);
  assert.equal(organization.shortName, "Example");
});

test("CSV export is organization scoped and never returns credentials", async () => {
  const controller = createOrganizationDashboardController({
    MembershipModel: { find: () => query([{ user: ids.member }]) },
    UserModel: {
      find: () => query([{ _id: ids.member, name: "Member", email: "member@example.edu", password: "SECRET" }]),
    },
  });
  const res = response();
  await controller.csvExport({
    organizationId: ids.org,
    query: { type: "members" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["Content-Type"], /text\/csv/);
  assert.doesNotMatch(String(res.body), /SECRET/);
});

test("analytics supports granularity, date ranges, and chart distributions", async () => {
  let rideFilter;
  let bookingFilter;
  const controller = createOrganizationDashboardController({
    MembershipModel: {
      find: () => query([
        { user: ids.member, createdAt: new Date("2026-11-01T00:00:00Z") },
      ]),
    },
    RideModel: {
      find: (filter) => {
        rideFilter = filter;
        return query([{
          _id: ids.ride,
          driver: ids.member,
          status: "completed",
          createdAt: new Date("2026-11-10T00:00:00Z"),
          pickupLocationName: "A",
          dropLocationName: "B",
        }]);
      },
    },
    BookingModel: {
      find: (filter) => {
        bookingFilter = filter;
        return query([{
          passenger: ids.member,
          createdAt: new Date("2026-11-10T00:00:00Z"),
        }]);
      },
    },
  });
  const res = response();
  await controller.analytics({
    organizationId: ids.org,
    query: { granularity: "monthly", from: "2026-11-01", to: "2026-11-30" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.analytics.granularity, "monthly");
  assert.ok(res.body.analytics.trends.length);
  assert.equal(res.body.analytics.rideStatusDistribution[0].status, "completed");
  assert.equal(res.body.analytics.memberRegistrations[0].members, 1);
  assert.ok(rideFilter.createdAt.$gte);
  assert.ok(bookingFilter.createdAt.$lte);
});

test("analytics rejects invalid date ranges", async () => {
  const controller = createOrganizationDashboardController({});
  const res = response();
  await controller.analytics({
    organizationId: ids.org,
    query: { from: "invalid-date" },
  }, res);
  assert.equal(res.statusCode, 400);
});

test("permission middleware denies direct module access without permission", async () => {
  const middleware = createRequireOrganizationPermission("members.suspend")();
  const res = response();
  await middleware(
    { user: { role: "organizationSubAdmin" }, organizationAdmin: { type: "sub", permissions: ["members.view"] } },
    res,
    () => {}
  );
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "ORGANIZATION_PERMISSION_REQUIRED");
});
