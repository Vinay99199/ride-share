import assert from "node:assert/strict";
import test from "node:test";
import { createRequireOrganizationMembership } from "../src/middleware/organizationMembership.middleware.js";

const response = () => ({
  statusCode: 200,
  body: undefined,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const membershipQuery = (value) => ({
  lean: async () => value,
});

test("organization membership middleware blocks users without an active membership", async () => {
  let membershipFilter;
  const middleware = createRequireOrganizationMembership({
    MembershipModel: {
      findOne(filter) {
        membershipFilter = filter;
        return membershipQuery(null);
      },
    },
  });
  const res = response();
  let passed = false;

  await middleware({ user: { _id: "user-id", role: "passenger" } }, res, () => {
    passed = true;
  });

  assert.equal(passed, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "ORGANIZATION_MEMBERSHIP_REQUIRED");
  assert.equal(membershipFilter.status, "active");
});

test("organization membership middleware allows active members of active organizations", async () => {
  const membership = { organization: "organization-id", status: "active" };
  const middleware = createRequireOrganizationMembership({
    MembershipModel: {
      findOne: () => membershipQuery(membership),
    },
    OrganizationModel: {
      findById: () => ({
        select() {
          return this;
        },
        lean: async () => ({ isActive: true, approvalStatus: "approved" }),
      }),
    },
  });
  const req = { user: { _id: "user-id", role: "driver" } };
  const res = response();
  let passed = false;

  await middleware(req, res, () => {
    passed = true;
  });

  assert.equal(passed, true);
  assert.equal(req.organizationMembership, membership);
});
