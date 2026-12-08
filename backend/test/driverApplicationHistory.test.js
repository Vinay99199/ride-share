import assert from "node:assert/strict";
import test from "node:test";
import { createDriverApplicationController } from "../src/controllers/driverApplication.controller.js";

const userId = "65a1234567890abcdef40001";
const records = [
  {
    _id: "65a1234567890abcdef40003",
    licenseNumber: "LICENSE-9876",
    vehicleNumber: "BIKE-456",
    vehicleType: "bike",
    status: "pending",
    createdAt: new Date("2026-02-02T00:00:00.000Z"),
  },
  {
    _id: "65a1234567890abcdef40002",
    licenseNumber: "LICENSE-1234",
    vehicleNumber: "CAR-123",
    vehicleType: "car",
    status: "rejected",
    rejectionReason: "Provide updated details.",
    createdAt: new Date("2026-01-02T00:00:00.000Z"),
  },
];

test("driver application history is account-scoped and masks license numbers", async () => {
  let filter;
  const controller = createDriverApplicationController({
    DriverApplicationModel: {
      find: (value) => {
        filter = value;
        return {
          sort(value) {
            assert.deepEqual(value, { createdAt: -1, _id: -1 });
            return this;
          },
          lean: async () => records,
        };
      },
    },
    logger: { error() {} },
  });
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await controller.listMyDriverApplications({ user: { _id: userId } }, res);

  assert.deepEqual(filter, { user: userId });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    res.body.applications.map((application) => application.licenseNumber),
    ["****9876", "****1234"]
  );
  assert.equal(res.body.applications[1].rejectionReason, "Provide updated details.");
  assert.equal(Object.hasOwn(res.body.applications[0], "userId"), false);
});

test("driver application submission notifies the applicant and active platform reviewers", async () => {
  const reviewerId = "65a1234567890abcdef40004";
  const notifications = [];
  const controller = createDriverApplicationController({
    DriverApplicationModel: {
      findOne: () => ({
        sort() { return this; },
        then(resolve) { return Promise.resolve(null).then(resolve); },
      }),
      create: async (application) => ({
        _id: "65a1234567890abcdef40005",
        ...application,
      }),
    },
    reviewerRecipients: async (applicantId) => [
      { _id: applicantId },
      { _id: reviewerId },
    ],
    notifications: {
      notifyAfterCommit: async (entries) => notifications.push(...entries),
    },
    logger: { error() {} },
  });
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await controller.applyForDriver({
    user: { _id: userId, role: "driver" },
    body: {
      licenseNumber: "LICENSE-1234",
      vehicleNumber: "CAR-123",
      vehicleType: "car",
    },
  }, res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(notifications.map((item) => item.recipient), [
    userId,
    reviewerId,
  ]);
  assert.equal(notifications[1].type, "driver_application_submitted");
  assert.equal(notifications[1].message.includes("LICENSE-1234"), false);
});
