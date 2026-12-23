import mongoose from "mongoose";
import Organization from "../models/Organization.js";
import OrganizationMembership from "../models/OrganizationMembership.js";
import User from "../models/User.js";
import AdminAuditLog from "../models/AdminAuditLog.js";
import {
  generateOrganizationMembershipCode,
  hashOrganizationMembershipCode,
} from "../services/organizationCode.service.js";
import notificationService from "../services/notification.service.js";

const publicOrganizationFields =
  "_id name shortName type city state country website logoUrl description";
const inSession = (query, session) =>
  query && typeof query.session === "function" ? query.session(session) : query;
const failure = (statusCode, message, code) =>
  Object.assign(new Error(message), { statusCode, code });
const userAccountType = (role) => role === "driver" ? "driver" : "passenger";
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const createOrganizationMembershipController = ({
  mongooseInstance = mongoose,
  OrganizationModel = Organization,
  MembershipModel = OrganizationMembership,
  UserModel = User,
  AuditModel = AdminAuditLog,
  notifications = notificationService,
  logger = console,
  codeGenerator = generateOrganizationMembershipCode,
  hashCode = hashOrganizationMembershipCode,
  now = () => new Date(),
} = {}) => {
  const activeOrganizationFilter = {
    isActive: { $ne: false },
    $or: [
      { approvalStatus: "approved" },
      { approvalStatus: { $exists: false } },
    ],
  };

  const withTransaction = async (operation) => {
    const session = await mongooseInstance.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await operation(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  };

  const recordAudit = async (session, req, data) => {
    const records = await AuditModel.create([{
      admin: req.user._id,
      organization: req.organizationId,
      ...data,
    }], { session });
    return records[0];
  };

  const validateCode = async (req, res) => {
    const rawCode = req.body?.code;
    if (typeof rawCode !== "string" || rawCode.trim().length < 12 || rawCode.trim().length > 100) {
      return res.status(400).json({ success: false, message: "Enter a valid Organization Membership Code" });
    }
    try {
      const organization = await OrganizationModel.findOne({
        membershipCodeHash: hashCode(rawCode),
        ...activeOrganizationFilter,
      }).select(publicOrganizationFields).lean();
      if (!organization) {
        return res.status(404).json({ success: false, message: "Organization Membership Code is invalid or inactive" });
      }
      return res.status(200).json({ success: true, organization });
    } catch (error) {
      logger.error("Organization membership code validation error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to validate Organization Membership Code" });
    }
  };

  const myMembership = async (req, res) => {
    try {
      let query = MembershipModel.find({ user: req.user._id })
        .select("organization status requestedAccountType requestedAt reviewedAt reviewedBy rejectionReason createdAt updatedAt")
        .sort({ requestedAt: -1, createdAt: -1 });
      if (typeof query.populate === "function") {
        query = query.populate("organization", publicOrganizationFields);
      }
      const memberships = await query.lean();
      return res.status(200).json({ success: true, memberships });
    } catch (error) {
      logger.error("Load user's organization memberships error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to load organization membership status" });
    }
  };

  const requestMembership = async (req, res) => {
    const rawCode = req.body?.code;
    if (typeof rawCode !== "string" || rawCode.trim().length < 12 || rawCode.trim().length > 100) {
      return res.status(400).json({ success: false, message: "Enter a valid Organization Membership Code" });
    }
    if (!["user", "passenger", "driver"].includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: "Only Passenger and Driver accounts can request organization membership" });
    }
    if (req.user.isEmailVerified !== true) {
      return res.status(403).json({ success: false, code: "EMAIL_VERIFICATION_REQUIRED", message: "Verify your account email before requesting organization membership" });
    }

    try {
      const result = await withTransaction(async (session) => {
        const codeHash = hashCode(rawCode);
        const organization = await inSession(
          OrganizationModel.findOne({
            membershipCodeHash: codeHash,
            ...activeOrganizationFilter,
          }).select("_id name"),
          session
        ).lean();
        if (!organization) throw failure(404, "Organization Membership Code is invalid or inactive");

        const user = await inSession(
          UserModel.findById(req.user._id).select("_id name email role isEmailVerified isActive organization"),
          session
        );
        if (!user || user.isActive === false) throw failure(403, "An active AVONEX account is required");
        if (user.isEmailVerified !== true) {
          throw failure(403, "Verify your account email before requesting organization membership", "EMAIL_VERIFICATION_REQUIRED");
        }
        if (user.organization && String(user.organization) !== String(organization._id)) {
          throw failure(409, "Remove your existing organization membership before requesting another", "USER_ALREADY_IN_ORGANIZATION");
        }
        const activeMembership = await inSession(
          MembershipModel.findOne({ user: user._id, status: "active" }).select("_id organization"),
          session
        ).lean();
        if (activeMembership && String(activeMembership.organization) !== String(organization._id)) {
          throw failure(409, "You already have an active organization membership", "USER_ALREADY_IN_ORGANIZATION");
        }
        const otherPendingRequest = await inSession(
          MembershipModel.findOne({ user: user._id, status: "pending" }).select("_id organization"),
          session
        ).lean();
        if (otherPendingRequest && String(otherPendingRequest.organization) !== String(organization._id)) {
          throw failure(409, "You already have a pending request for another organization", "MEMBERSHIP_REQUEST_PENDING");
        }

        const existing = await inSession(
          MembershipModel.findOne({ user: user._id, organization: organization._id }),
          session
        );
        if (existing?.status === "pending") {
          throw failure(409, "A membership request is already pending for this organization", "MEMBERSHIP_REQUEST_PENDING");
        }
        if (existing?.status === "active") {
          throw failure(409, "You are already an active member of this organization", "MEMBERSHIP_ALREADY_ACTIVE");
        }
        if (existing?.status === "suspended") {
          throw failure(409, "Your membership is suspended. Contact the organization administrator for assistance", "MEMBERSHIP_SUSPENDED");
        }

        const requestedAt = now();
        const accountType = userAccountType(user.role);
        const previousStatus = existing?.status || null;
        let membership;
        if (existing) {
          existing.organizationEmail = user.email;
          existing.status = "pending";
          existing.requestedAccountType = accountType;
          existing.requestedAt = requestedAt;
          existing.reviewedAt = undefined;
          existing.reviewedBy = undefined;
          existing.rejectionReason = undefined;
          existing.emailVerified = false;
          existing.verificationSource = "membership_code";
          membership = await existing.save({ session });
        } else {
          [membership] = await MembershipModel.create([{
            user: user._id,
            organization: organization._id,
            organizationEmail: user.email,
            status: "pending",
            requestedAccountType: accountType,
            requestedAt,
            emailVerified: false,
            verificationSource: "membership_code",
          }], { session });
        }
        if (String(user.organization || "") === String(organization._id)) {
          user.organization = undefined;
        }
        user.organizationMembershipStatus = "pending";
        await user.save({ session });

        await recordAudit(session, req, {
          organization: organization._id,
          action: "organization.membership.request",
          entityType: "organizationMembership",
          entityId: membership._id,
          previousStatus,
          newStatus: "pending",
          fieldsChanged: ["status", "requestedAccountType", "requestedAt"],
        });
        return { membershipId: membership._id, organizationName: organization.name };
      });

      return res.status(201).json({
        success: true,
        message: `Your request to join ${result.organizationName} has been sent for approval`,
        membershipId: result.membershipId,
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ success: false, code: "MEMBERSHIP_REQUEST_PENDING", message: "A membership request is already pending for this organization" });
      }
      if (error.statusCode) {
        return res.status(error.statusCode).json({
          success: false,
          ...(error.code ? { code: error.code } : {}),
          message: error.message,
        });
      }
      logger.error("Organization membership request error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to submit organization membership request" });
    }
  };

  const listRequests = async (req, res) => {
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    const status = req.query.status || "pending";
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ success: false, message: "Invalid pagination" });
    }
    if (!["pending", "active", "rejected", "all"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid membership request status" });
    }
    if (search.length > 100) {
      return res.status(400).json({ success: false, message: "Applicant search is too long" });
    }
    const filter = { organization: req.organizationId };
    if (status !== "all") filter.status = status;
    if (req.query.accountType && !["passenger", "driver"].includes(req.query.accountType)) {
      return res.status(400).json({ success: false, message: "Invalid account type" });
    }
    if (req.query.accountType) filter.requestedAccountType = req.query.accountType;

    try {
      if (search) {
        const pattern = new RegExp(escapeRegex(search), "i");
        const matchingUsers = await UserModel.find({
          $or: [{ name: pattern }, { email: pattern }],
        }).select("_id").lean();
        filter.user = { $in: matchingUsers.map((item) => item._id) };
      }
      const [requests, total] = await Promise.all([
        MembershipModel.find(filter)
          .select("user organization organizationEmail status requestedAccountType requestedAt reviewedAt reviewedBy rejectionReason createdAt")
          .populate("user", "name email profileImageUrl role isActive")
          .sort({ requestedAt: -1, createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        MembershipModel.countDocuments(filter),
      ]);
      return res.status(200).json({
        success: true,
        requests: requests.map((item) => ({
          id: item._id,
          applicant: item.user
            ? {
                id: item.user._id,
                name: item.user.name,
                email: item.user.email,
                role: item.requestedAccountType || userAccountType(item.user.role),
                isActive: item.user.isActive !== false,
              }
            : { email: item.organizationEmail, role: item.requestedAccountType || "passenger" },
          status: item.status,
          requestedAt: item.requestedAt || item.createdAt,
          reviewedAt: item.reviewedAt || null,
          rejectionReason: item.rejectionReason || null,
        })),
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      });
    } catch (error) {
      logger.error("List organization membership requests error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to load organization membership requests" });
    }
  };

  const decideRequest = async (req, res) => {
    const membershipId = req.params.membershipId;
    const { decision, reason } = req.body || {};
    if (!mongooseInstance.isValidObjectId(membershipId)) {
      return res.status(400).json({ success: false, message: "Invalid membership request ID" });
    }
    if (!["approve", "reject"].includes(decision)) {
      return res.status(400).json({ success: false, message: "Choose approve or reject" });
    }
    const rejectionReason = typeof reason === "string" ? reason.trim() : "";
    if (decision === "reject" && (!rejectionReason || rejectionReason.length > 500)) {
      return res.status(400).json({ success: false, message: "Provide a rejection reason of up to 500 characters" });
    }

    let notification;
    try {
      const outcome = await withTransaction(async (session) => {
        const membership = await inSession(
          MembershipModel.findOne({
            _id: membershipId,
            organization: req.organizationId,
            status: "pending",
          }),
          session
        );
        if (!membership) throw failure(409, "This request is no longer pending", "MEMBERSHIP_REQUEST_NOT_PENDING");

        const [organization, user] = await Promise.all([
          inSession(
            OrganizationModel.findOne({
              _id: req.organizationId,
              ...activeOrganizationFilter,
            }).select("_id name"),
            session
          ).lean(),
          inSession(
            UserModel.findById(membership.user).select("_id name email role isActive organization"),
            session
          ),
        ]);
        if (!organization) throw failure(403, "Organization is inactive or not approved");
        if (!user || user.isActive === false) throw failure(409, "Applicant account is unavailable");

        const timestamp = now();
        const previousStatus = membership.status;
        const approved = decision === "approve";
        if (approved) {
          const otherActive = await inSession(
            MembershipModel.findOne({
              user: user._id,
              status: "active",
              organization: { $ne: req.organizationId },
            }).select("_id"),
            session
          ).lean();
          if (otherActive || (user.organization && String(user.organization) !== String(req.organizationId))) {
            throw failure(409, "Applicant already has an active organization membership", "USER_ALREADY_IN_ORGANIZATION");
          }
          membership.status = "active";
          membership.emailVerified = false;
          membership.verificationSource = "membership_code";
          user.organization = req.organizationId;
          user.organizationEmailVerified = false;
          user.organizationMembershipStatus = "active";
        } else {
          membership.status = "rejected";
          membership.rejectionReason = rejectionReason;
          if (String(user.organization || "") === String(req.organizationId)) {
            user.organization = undefined;
          }
          if (!user.organization) {
            user.organizationMembershipStatus = "rejected";
          }
        }
        membership.reviewedAt = timestamp;
        membership.reviewedBy = req.user._id;
        await membership.save({ session });
        await user.save({ session });
        const audit = await recordAudit(session, req, {
          action: approved ? "organization.membership.approve" : "organization.membership.reject",
          entityType: "organizationMembership",
          entityId: membership._id,
          previousStatus,
          newStatus: membership.status,
          decisionAt: timestamp,
          ...(approved ? {} : { reason: rejectionReason }),
          fieldsChanged: ["status", "reviewedAt", "reviewedBy", ...(approved ? ["organization"] : ["rejectionReason"])],
        });
        notification = {
          recipient: user._id,
          type: "organization_membership_updated",
          title: approved ? "Organization membership approved" : "Organization membership declined",
          message: approved
            ? `Your request to join ${organization.name} was approved.`
            : `Your request to join ${organization.name} was declined. Reason: ${rejectionReason}`,
          eventKey: `organization-membership:${audit._id || membership._id}:${membership.status}`,
        };
        return { status: membership.status, organizationName: organization.name };
      });
      if (notification) await notifications.notifyAfterCommit([notification]);
      return res.status(200).json({
        success: true,
        message: outcome.status === "active" ? "Membership request approved" : "Membership request rejected",
        status: outcome.status,
      });
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({
          success: false,
          ...(error.code ? { code: error.code } : {}),
          message: error.message,
        });
      }
      logger.error("Review organization membership request error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to review organization membership request" });
    }
  };

  const membershipHistory = async (req, res) => {
    if (!mongooseInstance.isValidObjectId(req.params.membershipId)) {
      return res.status(400).json({ success: false, message: "Invalid membership ID" });
    }
    const membership = await MembershipModel.findOne({
      _id: req.params.membershipId,
      organization: req.organizationId,
    }).select("_id").lean();
    if (!membership) return res.status(404).json({ success: false, message: "Organization membership not found" });
    const history = await AuditModel.find({
      organization: req.organizationId,
      entityType: "organizationMembership",
      entityId: membership._id,
    }).populate("admin", "name email").sort({ createdAt: -1 }).lean();
    return res.status(200).json({ success: true, history });
  };

  const rotateCode = async (req, res) => {
    if (req.organizationAdmin?.type !== "main") {
      return res.status(403).json({ success: false, message: "Only the Organization Main Admin can generate or rotate the membership code" });
    }
    const code = codeGenerator();
    try {
      const codeHash = hashCode(code);
      await withTransaction(async (session) => {
        const organization = await inSession(
          OrganizationModel.findOneAndUpdate(
            { _id: req.organizationId, ...activeOrganizationFilter },
            { $set: { membershipCodeHash: codeHash } },
            { session, returnDocument: "after" }
          ),
          session
        );
        if (!organization) throw failure(404, "Organization not found");
        await recordAudit(session, req, {
          action: "organization.membership_code.rotate",
          entityType: "organizationMembershipCode",
          entityId: req.organizationId,
          previousStatus: null,
          newStatus: "active",
          fieldsChanged: ["membershipCodeHash"],
        });
      });
      return res.status(200).json({
        success: true,
        message: "Organization Membership Code generated. Copy and share it securely; it will not be shown again.",
        membershipCode: code,
      });
    } catch (error) {
      if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
      logger.error("Rotate organization membership code error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to generate Organization Membership Code" });
    }
  };

  const revokeCode = async (req, res) => {
    try {
      await withTransaction(async (session) => {
        const organization = await inSession(
          OrganizationModel.findOneAndUpdate(
            { _id: req.organizationId, membershipCodeHash: { $exists: true } },
            { $unset: { membershipCodeHash: 1 } },
            { session, returnDocument: "after" }
          ),
          session
        );
        if (!organization) throw failure(404, "No active Organization Membership Code exists");
        await recordAudit(session, req, {
          action: "organization.membership_code.revoke",
          entityType: "organizationMembershipCode",
          entityId: req.organizationId,
          previousStatus: "active",
          newStatus: "revoked",
          fieldsChanged: ["membershipCodeHash"],
        });
      });
      return res.status(200).json({ success: true, message: "Organization Membership Code revoked" });
    } catch (error) {
      if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
      logger.error("Revoke organization membership code error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to revoke Organization Membership Code" });
    }
  };

  return {
    validateCode,
    myMembership,
    requestMembership,
    listRequests,
    decideRequest,
    membershipHistory,
    rotateCode,
    revokeCode,
  };
};
