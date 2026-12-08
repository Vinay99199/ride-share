import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import Organization from "../models/Organization.js";
import OrganizationMembership from "../models/OrganizationMembership.js";
import OrganizationApplication from "../models/OrganizationApplication.js";
import OrganizationSetupTransaction from "../models/OrganizationSetupTransaction.js";
import OrganizationOfficialEmailChange from "../models/OrganizationOfficialEmailChange.js";
import User from "../models/User.js";
import AdminAuditLog from "../models/AdminAuditLog.js";
import { runAuditedAdminAction } from "../services/adminAudit.service.js";
import sessionService, {
  clearRefreshTokenCookie,
} from "../services/session.service.js";
import { sendOrganizationEmail } from "../utils/email.js";
import { disconnectUserSockets } from "../realtime/tracking.socket.js";
import { hashOrganizationCode } from "../services/organizationCode.service.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const generatedOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
const maskEmail = (email) => {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
};
const otpDigest = (changeId, email, otp, key) => {
  if (!key) throw new Error("ORGANIZATION_EMAIL_CHANGE_SECRET or JWT_SECRET is required");
  return createHmac("sha256", key)
    .update(`${changeId}:${email}:${otp}`)
    .digest("hex");
};
const equalDigest = (actual, expected) => {
  if (typeof actual !== "string" || typeof expected !== "string") return false;
  const actualBytes = Buffer.from(actual, "hex");
  const expectedBytes = Buffer.from(expected, "hex");
  return actualBytes.length === expectedBytes.length &&
    timingSafeEqual(actualBytes, expectedBytes);
};
const equalHexDigest = (actual, expected) => {
  if (
    typeof actual !== "string" ||
    typeof expected !== "string" ||
    !/^[a-f\d]{64}$/i.test(actual) ||
    !/^[a-f\d]{64}$/i.test(expected)
  ) {
    return false;
  }
  return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
};
const sendError = (res, status, message, extra = {}) =>
  res.status(status).json({ success: false, message, ...extra });

export const createOrganizationOfficialEmailChangeController = ({
  mongoose: mongooseInstance = mongoose,
  OrganizationModel = Organization,
  MembershipModel = OrganizationMembership,
  ApplicationModel = OrganizationApplication,
  SetupModel = OrganizationSetupTransaction,
  ChangeModel = OrganizationOfficialEmailChange,
  UserModel = User,
  AuditModel = AdminAuditLog,
  bcryptLibrary = bcrypt,
  sessions = sessionService,
  clearRefreshCookie = clearRefreshTokenCookie,
  emailSender = sendOrganizationEmail,
  organizationCodeHasher = hashOrganizationCode,
  disconnectSockets = disconnectUserSockets,
  otpGenerator = generatedOtp,
  secret = () =>
    process.env.ORGANIZATION_EMAIL_CHANGE_SECRET || process.env.JWT_SECRET,
  now = () => new Date(),
  logger = console,
} = {}) => {
  const findMainAdminContext = async (req, includePassword = false) => {
    if (
      req.user?.role !== "organizationAdmin" ||
      req.organizationAdmin?.type !== "main" ||
      String(req.organizationAdmin?.user ?? req.user._id) !== String(req.user._id)
    ) {
      return null;
    }

    const organization = await OrganizationModel.findOne({
      _id: req.organizationId,
      adminId: req.user._id,
      isActive: { $ne: false },
      approvalStatus: "approved",
    })
      .select("+organizationCodeHash")
      .lean();
    if (!organization?.officialEmail) return null;

    let userQuery = UserModel.findById(req.user._id);
    if (includePassword) userQuery = userQuery.select("+password +authVersion");
    const user = await userQuery.lean();
    if (
      !user ||
      user.role !== "organizationAdmin" ||
      user.isActive === false ||
      user.isEmailVerified !== true ||
      String(user.organization) !== String(organization._id)
    ) {
      return null;
    }
    return { organization, user };
  };

  const verifyMainAdminCredential = async (context, credential) => {
    if (await bcryptLibrary.compare(credential, context.user.password)) {
      return true;
    }

    if (
      context.organization.organizationCodeAccessEnabled !== true ||
      typeof context.organization.organizationCodeHash !== "string" ||
      !/^[a-f\d]{64}$/i.test(context.organization.organizationCodeHash)
    ) {
      return false;
    }

    return equalHexDigest(
      organizationCodeHasher(credential),
      context.organization.organizationCodeHash
    );
  };

  const hasEmailConflict = async ({
    email,
    organizationId,
    userId,
    session,
  }) => {
    const organizationQuery = OrganizationModel.findOne({
      officialEmail: email,
      _id: { $ne: organizationId },
    });
    const userQuery = UserModel.findOne({
      email,
      _id: { $ne: userId },
    });
    const applicationQuery = ApplicationModel.findOne({
      $or: [{ contactEmail: email }, { representativeEmail: email }],
      status: { $nin: ["rejected"] },
    });
    const setupQuery = SetupModel.findOne({
      officialEmail: email,
      operation: "create",
      status: { $in: ["otp_pending", "processing", "delivery_pending"] },
    });
    const queries = [organizationQuery, userQuery, applicationQuery, setupQuery]
      .map((query) => query.session ? query.session(session) : query)
      .map((query) => query.lean ? query.lean() : query);
    const [organization, user, application, setup] = await Promise.all(queries);
    return Boolean(organization || user || application || setup);
  };

  const getStatus = async (req, res) => {
    try {
      const context = await findMainAdminContext(req);
      if (!context) {
        return res.status(200).json({ success: true, eligible: false, pendingChange: null });
      }
      const pending = await ChangeModel.findOne({
        organization: context.organization._id,
        status: { $in: ["otp_pending", "delivery_pending"] },
      }).lean();
      const isUnexpired = pending?.otpExpiresAt &&
        new Date(pending.otpExpiresAt) > now();
      return res.status(200).json({
        success: true,
        eligible: true,
        pendingChange: isUnexpired
          ? {
              id: String(pending._id),
              recipient: maskEmail(pending.newEmail),
              expiresAt: pending.otpExpiresAt,
              resendAvailableAt: pending.otpSentAt
                ? new Date(new Date(pending.otpSentAt).getTime() + 60_000)
                : now(),
            }
          : null,
      });
    } catch (error) {
      logger.error(
        "Organization official email change status failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return sendError(res, 500, "Unable to load official email change status");
    }
  };

  const sendOtp = async (record, otp, res, statusCode, otpHash = record.otpHash) => {
    try {
      await emailSender({
        to: record.newEmail,
        subject: "Verify your new AVONEX organization email",
        heading: "Confirm the new official organization email",
        message: `Your AVONEX organization email verification code is ${otp}. It expires in 10 minutes. Enter it only in the authenticated organization settings page.`,
      });
      await ChangeModel.updateOne(
        { _id: record._id, otpHash },
        { $set: { status: "otp_pending" } }
      );
      return res.status(statusCode).json({
        success: true,
        changeId: String(record._id),
        recipient: maskEmail(record.newEmail),
        expiresAt: record.otpExpiresAt,
        resendAvailableAt: new Date(new Date(record.otpSentAt).getTime() + 60_000),
        message: "A verification code was sent to the requested new official email",
      });
    } catch (error) {
      logger.error(
        "Organization official email OTP delivery failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return sendError(
        res,
        502,
        "The verification email could not be delivered. Retry after one minute.",
        {
          retryable: true,
          changeId: String(record._id),
          recipient: maskEmail(record.newEmail),
          resendAvailableAt: new Date(new Date(record.otpSentAt).getTime() + 60_000),
        }
      );
    }
  };

  const requestChange = async (req, res) => {
    const body = req.body;
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== 2 ||
      !Object.hasOwn(body, "newEmail") ||
      !Object.hasOwn(body, "currentPassword") ||
      typeof body.newEmail !== "string" ||
      typeof body.currentPassword !== "string"
    ) {
      return sendError(
        res,
        400,
        "A new official email and current password or Organization Code are required"
      );
    }
    const newEmail = body.newEmail.trim().toLowerCase();
    if (!emailPattern.test(newEmail) || newEmail.length > 254) {
      return sendError(res, 400, "Enter a valid new official email");
    }

    try {
      const context = await findMainAdminContext(req, true);
      if (!context) return sendError(res, 403, "Active organization Main Admin access required");
      if (newEmail === context.organization.officialEmail) {
        return sendError(res, 400, "The new email must differ from the current official email");
      }
      if (!(await verifyMainAdminCredential(context, body.currentPassword))) {
        return sendError(
          res,
          401,
          "Current password or Organization Code is incorrect"
        );
      }
      if (await hasEmailConflict({
        email: newEmail,
        organizationId: context.organization._id,
        userId: context.user._id,
      })) {
        return sendError(res, 409, "The new email is already in use or reserved");
      }

      const sentAt = now();
      const otp = String(otpGenerator());
      if (!/^\d{6}$/.test(otp)) throw new Error("Organization email OTP generator returned an invalid code");
      const session = await mongooseInstance.startSession();
      let record;
      try {
        await session.withTransaction(async () => {
          await ChangeModel.updateMany(
            {
              status: { $in: ["otp_pending", "delivery_pending"] },
              otpExpiresAt: { $lte: sentAt },
            },
            {
              $set: { status: "expired" },
              $unset: { newEmail: "", otpHash: "", otpExpiresAt: "" },
            },
            { session }
          );
          await ChangeModel.deleteMany(
            {
              organization: context.organization._id,
              status: { $in: ["expired", "completed"] },
            },
            { session }
          );
          const active = await ChangeModel.findOne({
            organization: context.organization._id,
            status: { $in: ["otp_pending", "delivery_pending", "processing"] },
            otpExpiresAt: { $gt: sentAt },
          }).session(session).lean();
          if (active) {
            throw Object.assign(new Error("An official email change is already pending"), {
              statusCode: 409,
            });
          }
          if (await hasEmailConflict({
            email: newEmail,
            organizationId: context.organization._id,
            userId: context.user._id,
            session,
          })) {
            throw Object.assign(new Error("The new email is already in use or reserved"), {
              statusCode: 409,
            });
          }

          const changeId = new mongooseInstance.Types.ObjectId();
          [record] = await ChangeModel.create([{
            _id: changeId,
            organization: context.organization._id,
            requestedBy: context.user._id,
            oldEmail: context.organization.officialEmail,
            newEmail,
            status: "delivery_pending",
            otpHash: otpDigest(String(changeId), newEmail, otp, secret()),
            otpAttempts: 0,
            otpExpiresAt: new Date(sentAt.getTime() + 10 * 60 * 1000),
            otpSentAt: sentAt,
          }], { session });
        });
      } finally {
        await session.endSession();
      }
      return sendOtp(record, otp, res, 201);
    } catch (error) {
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      if (error.code === 11000) return sendError(res, 409, "The new email is already in use or reserved");
      logger.error(
        "Organization official email change request failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return sendError(res, 500, "Unable to start official email change");
    }
  };

  const resendOtp = async (req, res) => {
    if (!mongooseInstance.isValidObjectId(req.params.changeId)) {
      return sendError(res, 400, "Invalid email change ID");
    }
    if (
      !req.body ||
      typeof req.body !== "object" ||
      Array.isArray(req.body) ||
      Object.keys(req.body).length !== 1 ||
      typeof req.body.currentPassword !== "string"
    ) {
      return sendError(
        res,
        400,
        "Current password or Organization Code is required"
      );
    }
    try {
      const context = await findMainAdminContext(req, true);
      if (!context) return sendError(res, 403, "Active organization Main Admin access required");
      if (!(await verifyMainAdminCredential(context, req.body.currentPassword))) {
        return sendError(res, 401, "Current password or Organization Code is incorrect");
      }

      const record = await ChangeModel.findOne({
        _id: req.params.changeId,
        organization: context.organization._id,
        requestedBy: context.user._id,
        status: { $in: ["otp_pending", "delivery_pending"] },
      }).select("+otpHash +otpAttempts");
      if (!record) return sendError(res, 404, "Pending official email change not found");
      if (
        record.otpSentAt &&
        now().getTime() - new Date(record.otpSentAt).getTime() < 60_000
      ) {
        return sendError(res, 429, "Wait one minute before requesting another verification code");
      }

      const sentAt = now();
      const otp = String(otpGenerator());
      if (!/^\d{6}$/.test(otp)) throw new Error("Organization email OTP generator returned an invalid code");
      const otpHash = otpDigest(String(record._id), record.newEmail, otp, secret());
      const resent = await ChangeModel.findOneAndUpdate(
        {
          _id: record._id,
          organization: context.organization._id,
          requestedBy: context.user._id,
          status: { $in: ["otp_pending", "delivery_pending"] },
          $or: [
            { otpSentAt: { $exists: false } },
            { otpSentAt: { $lte: new Date(sentAt.getTime() - 60_000) } },
          ],
        },
        {
          $set: {
            status: "delivery_pending",
            otpHash,
            otpAttempts: 0,
            otpExpiresAt: new Date(sentAt.getTime() + 10 * 60 * 1000),
            otpSentAt: sentAt,
          },
        },
        { returnDocument: "after" }
      );
      if (!resent) {
        const stillPending = await ChangeModel.findOne({
          _id: record._id,
          organization: context.organization._id,
          requestedBy: context.user._id,
          status: { $in: ["otp_pending", "delivery_pending"] },
        }).lean();
        if (!stillPending) return sendError(res, 404, "Pending official email change not found");
        return sendError(res, 429, "Wait one minute before requesting another verification code");
      }
      return sendOtp(resent, otp, res, 200, otpHash);
    } catch (error) {
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      logger.error(
        "Organization official email OTP resend failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return sendError(res, 500, "Unable to resend the official email verification code");
    }
  };

  const verifyChange = async (req, res) => {
    const { changeId } = req.params;
    const body = req.body;
    if (!mongooseInstance.isValidObjectId(changeId)) {
      return sendError(res, 400, "Invalid email change ID");
    }
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      typeof body.otp !== "string" ||
      !/^\d{6}$/.test(body.otp)
    ) {
      return sendError(res, 400, "Enter the 6-digit email verification code");
    }

    try {
      const context = await findMainAdminContext(req);
      if (!context) return sendError(res, 403, "Active organization Main Admin access required");
      const record = await ChangeModel.findOne({
        _id: changeId,
        organization: context.organization._id,
        requestedBy: context.user._id,
        status: "otp_pending",
      }).select("+otpHash +otpAttempts").lean();
      if (!record) return sendError(res, 404, "Pending official email change not found");
      if (!record.otpExpiresAt || new Date(record.otpExpiresAt) <= now()) {
        return sendError(res, 410, "The verification code expired. Request a new code.");
      }
      if ((record.otpAttempts || 0) >= 5) {
        return sendError(res, 429, "Verification attempts exceeded. Request a new code.");
      }
      const oldEmail = record.oldEmail;
      const newEmail = record.newEmail;
      const adminEmailBeforeChange = context.user.email;
      if (!equalDigest(
        record.otpHash,
        otpDigest(String(record._id), record.newEmail, body.otp, secret())
      )) {
        await ChangeModel.updateOne(
          {
            _id: record._id,
            organization: context.organization._id,
            status: "otp_pending",
            otpHash: record.otpHash,
            otpAttempts: { $lt: 5 },
          },
          { $inc: { otpAttempts: 1 } }
        );
        return sendError(res, 400, "Invalid verification code");
      }

      const changedAt = now();
      await runAuditedAdminAction({
        mongoose: mongooseInstance,
        AuditLogModel: AuditModel,
        admin: context.user,
        organization: context.organization._id,
        action: "organization.official_email.change",
        entityType: "organization",
        entityId: context.organization._id,
        decisionAt: changedAt,
        reason: `Official email verified by one-time code: ${maskEmail(record.oldEmail)} to ${maskEmail(record.newEmail)}; prior organization access code revoked pending reissue`,
        fieldsChanged: [
          "officialEmail",
          ...(context.organization.supportEmail === record.oldEmail ? ["supportEmail"] : []),
          ...(adminEmailBeforeChange === record.oldEmail
            ? ["mainAdminEmail", "mainAdminOrganizationMembershipEmail"]
            : []),
          "organizationCodeCredentials",
          "mainAdminSessions",
        ],
        operation: async (session) => {
          const claimed = await ChangeModel.findOneAndUpdate(
            {
              _id: record._id,
              organization: context.organization._id,
              requestedBy: context.user._id,
              status: "otp_pending",
              otpHash: record.otpHash,
              otpExpiresAt: { $gt: changedAt },
              otpAttempts: { $lt: 5 },
            },
            {
              $set: { status: "processing" },
              $unset: { otpHash: "", otpExpiresAt: "" },
            },
            { returnDocument: "after", session }
          );
          if (!claimed) return null;

          if (await hasEmailConflict({
            email: claimed.newEmail,
            organizationId: context.organization._id,
            userId: context.user._id,
            session,
          })) {
            throw Object.assign(new Error("The new email is already in use or reserved"), {
              statusCode: 409,
            });
          }

          const adminUpdate = {
            $inc: { authVersion: 1 },
          };
          if (adminEmailBeforeChange === claimed.oldEmail) {
            adminUpdate.$set = {
              email: claimed.newEmail,
              isEmailVerified: true,
            };
            adminUpdate.$unset = {
              emailOtp: "",
              emailOtpHash: "",
              emailOtpExpiresAt: "",
              emailOtpAttempts: "",
              emailOtpLockedUntil: "",
              pendingEmail: "",
              pendingEmailOtpHash: "",
              pendingEmailOtpExpiresAt: "",
            };
          }
          const updatedAdmin = await UserModel.findOneAndUpdate(
            {
              _id: context.user._id,
              role: "organizationAdmin",
              organization: context.organization._id,
              isActive: { $ne: false },
              email: adminEmailBeforeChange,
            },
            adminUpdate,
            { returnDocument: "after", session }
          );
          if (!updatedAdmin) return null;
          if (adminEmailBeforeChange === claimed.oldEmail) {
            const updatedMembership = await MembershipModel.findOneAndUpdate(
              {
                user: context.user._id,
                organization: context.organization._id,
                status: "active",
              },
              {
                $set: {
                  organizationEmail: claimed.newEmail,
                  emailVerified: false,
                  verificationSource: "admin",
                },
              },
              { returnDocument: "after", session }
            );
            if (!updatedMembership) return null;
          }

          const organizationUpdate = {
            $set: {
              officialEmail: claimed.newEmail,
              organizationCodeAccessEnabled: false,
            },
            $unset: {
              organizationCode: "",
              organizationCodeHash: "",
              pendingOrganizationCodeHash: "",
              legacyOrganizationCodeHash: "",
              organizationPasswordHash: "",
            },
          };
          if (context.organization.supportEmail === claimed.oldEmail) {
            organizationUpdate.$set.supportEmail = claimed.newEmail;
          }
          const updated = await OrganizationModel.findOneAndUpdate(
            {
              _id: context.organization._id,
              adminId: context.user._id,
              officialEmail: claimed.oldEmail,
              isActive: { $ne: false },
              approvalStatus: "approved",
            },
            organizationUpdate,
            { returnDocument: "after", session }
          );
          if (!updated) return null;

          const completed = await ChangeModel.updateOne(
            { _id: claimed._id, status: "processing" },
            {
              $set: { status: "completed", completedAt: changedAt },
              $unset: { oldEmail: "", newEmail: "", otpHash: "", otpExpiresAt: "" },
            },
            { session }
          );
          if (!completed.modifiedCount) return null;
          return updated;
        },
      });

      const warnings = [];
      try {
        await sessions.revokeAllRefreshTokens(context.user._id);
      } catch (error) {
        logger.error(
          "Organization Main Admin refresh-session cleanup failed:",
          error instanceof Error ? error.name : "UnknownError"
        );
        warnings.push("Refresh sessions are invalidated by the account security version; cleanup is pending.");
      }
      try {
        await disconnectSockets(String(context.user._id));
      } catch (error) {
        logger.error(
          "Organization Main Admin socket disconnection failed:",
          error instanceof Error ? error.name : "UnknownError"
        );
        warnings.push("Some realtime connections may remain open until they reconnect.");
      }
      clearRefreshCookie(res);
      try {
        await emailSender({
          to: oldEmail,
          subject: "AVONEX organization email changed",
          heading: "Official organization email changed",
          message: "The official email for your AVONEX organization was changed after verification of the new address. Organization sign-in access was revoked pending a secure access-code reissue.",
        });
      } catch (error) {
        logger.error(
          "Organization official email change notice delivery failed:",
          error instanceof Error ? error.name : "UnknownError"
        );
        warnings.push("The change notice could not be delivered to the previous email address.");
      }

      return res.status(200).json({
        success: true,
        message: "Official email changed. Organization sign-in is disabled until the Platform Owner reissues an access code to the verified new email.",
        organization: {
          officialEmail: newEmail,
          organizationCodeAccessEnabled: false,
        },
        sessionInvalidated: true,
        ...(warnings.length ? { warnings } : {}),
      });
    } catch (error) {
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      if (error.code === 11000) return sendError(res, 409, "The new email is already in use or reserved");
      logger.error(
        "Organization official email verification failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return sendError(res, 500, "Unable to apply the verified official email change");
    }
  };

  return { getStatus, requestChange, resendOtp, verifyChange };
};
