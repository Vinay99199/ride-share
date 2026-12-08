import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { createIdentityVerificationController } from "../src/controllers/identityVerification.controller.js";
import Notification from "../src/models/Notification.js";
import { createNotificationService } from "../src/services/notification.service.js";

const query = (value) => ({
  select() { return this; },
  lean() { return Promise.resolve(value); },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

test("identity approval persists and emits the supported notification type", async () => {
  const applicantId = new mongoose.Types.ObjectId();
  const reviewerId = new mongoose.Types.ObjectId();
  const submittedAt = new Date("2026-12-01T10:00:00.000Z");
  const applicant = {
    _id: applicantId,
    verificationStatus: "pending",
    identityVerification: { submittedAt },
  };
  const persisted = [];
  const emitted = [];
  const errors = [];
  const notifications = createNotificationService({
    NotificationModel: {
      create: async (data) => {
        const document = new Notification(data);
        await document.validate();
        const record = document.toObject();
        record.createdAt = new Date();
        persisted.push(record);
        return record;
      },
    },
    emitToUser: async (recipient, notification) => {
      assert.ok(
        persisted.some((record) => String(record._id) === String(notification._id)),
        "notification must be persisted before it is emitted"
      );
      emitted.push({ recipient, notification });
    },
    logger: { error: (...args) => errors.push(args) },
  });
  const controller = createIdentityVerificationController({
    mongoose: {
      startSession: async () => ({
        withTransaction: async (operation) => operation(),
        endSession: async () => {},
      }),
    },
    UserModel: {
      findById: () => query(applicant),
      findOneAndUpdate: (_filter, update) =>
        query({
          _id: applicantId,
          verificationStatus: update.$set.verificationStatus,
        }),
    },
    AuditLogModel: { create: async (entries) => entries },
    notifications,
    logger: { error() {} },
  });
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await controller.reviewVerification(
    {
      user: { _id: reviewerId, role: "superAdmin" },
      params: { verificationId: String(applicantId) },
      body: { status: "verified" },
    },
    response
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.verification.status, "verified");
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].type, "identity_verification_approved");
  assert.equal(String(persisted[0].recipient), String(applicantId));
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].recipient, String(applicantId));
  assert.equal(emitted[0].notification.type, "identity_verification_approved");
  assert.deepEqual(errors, []);
});
