import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformOwnerIdentityController } from "../src/controllers/platformOwnerIdentity.controller.js";

const ownerId = "65a1234567890abcdef12345";
const owner = {
  _id: ownerId,
  role: "superAdmin",
  verificationStatus: "pending",
  identityVerification: {
    legalName: "Owner Legal Name",
    documentType: "passport",
    documentLast4: "1234",
    submittedAt: new Date("2026-12-01T10:00:00.000Z"),
  },
};

const response = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const query = (value) => ({
  select() { return this; },
  lean: async () => value,
});

const createController = (bootstrapOwner = owner) =>
  createPlatformOwnerIdentityController({
    BootstrapModel: {
      findById: (id) => {
        assert.equal(id, "super-admin");
        return { select: () => ({ lean: async () => ({ owner: bootstrapOwner?._id }) }) };
      },
    },
    UserModel: {
      findById: () => query(bootstrapOwner),
    },
    logger: { error() {} },
  });

test("bootstrap Platform Owner can view their identity status but has no self-review action", async () => {
  const controller = createController();
  const res = response();
  await controller.getStatus(
    { user: { _id: ownerId, role: "superAdmin" } },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.verification.status, "pending");
  assert.equal(res.body.verification.documentLast4, "1234");
  assert.deepEqual(Object.keys(controller), ["getStatus"]);
});

test("only the bootstrap Platform Owner can view owner identity status", async () => {
  const controller = createController();
  const res = response();
  await controller.getStatus(
    { user: { _id: "65a1234567890abcdef99999", role: "superAdmin" } },
    res
  );
  assert.equal(res.statusCode, 403);
});
