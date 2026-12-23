import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import Organization from "../models/Organization.js";
import OrganizationAdmin from "../models/OrganizationAdmin.js";
import SubAdminInvitation from "../models/SubAdminInvitation.js";
import OrganizationMembership from "../models/OrganizationMembership.js";
import AdminAuditLog from "../models/AdminAuditLog.js";
import User from "../models/User.js";
import { ALL_ORGANIZATION_PERMISSIONS } from "../permissions/organizationPermissions.js";
import { sendOrganizationEmail } from "../utils/email.js";
import notificationService from "../services/notification.service.js";

const invitationHash = (token, secret = process.env.JWT_SECRET) =>
  createHmac("sha256", secret || "avonex-development-invitation-secret")
    .update(token)
    .digest("hex");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const strongPassword = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
const inSession = (query, session) =>
  query && typeof query.session === "function" ? query.session(session) : query;

export const createOrganizationAdminController = ({
  OrganizationModel = Organization,
  AdminModel = OrganizationAdmin,
  InvitationModel = SubAdminInvitation,
  MembershipModel = OrganizationMembership,
  AuditModel = AdminAuditLog,
  UserModel = User,
  emailSender = sendOrganizationEmail,
  notifications = notificationService,
  bcryptLibrary = bcrypt,
  mongooseInstance = mongoose,
  logger = console,
} = {}) => {
  const requireSubAdminManager = (req, res) => {
    if (req.organizationAdmin?.type === "main") return true;
    if (
      req.user?.role === "organizationSubAdmin" &&
      req.organizationAdmin?.permissions?.includes("subAdmins.manage")
    ) return true;
    res.status(403).json({
      success: false,
      code: "ORGANIZATION_PERMISSION_REQUIRED",
      message: "Organization permission required: subAdmins.manage",
    });
    return false;
  };

  const getPermissions = async (req, res) => {
    const main = req.user?.role === "organizationAdmin";
    const assignment = req.organizationAdmin;
    return res.status(200).json({
      success: true,
      permissions: main
        ? ALL_ORGANIZATION_PERMISSIONS
        : assignment?.permissions || [],
      allPermissions: ALL_ORGANIZATION_PERMISSIONS,
    });
  };

  const inviteSubAdmin = async (req, res) => {
    if (!requireSubAdminManager(req, res)) return;
    const organizationId = req.organizationId;
    if (!organizationId) {
      return res.status(403).json({ success: false, message: "Organization scope was not established" });
    }
    const { email, name, permissions = [] } = req.body || {};
    if (typeof email !== "string" || !emailPattern.test(email.trim())) {
      return res.status(400).json({ success: false, message: "A valid invited email is required" });
    }
    if (!Array.isArray(permissions) || permissions.some((permission) => !ALL_ORGANIZATION_PERMISSIONS.includes(permission))) {
      return res.status(400).json({ success: false, message: "One or more requested permissions are invalid" });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const organization = await OrganizationModel.findById(organizationId).select("name").lean();
    if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
    const existingUser = await UserModel.findOne({ email: normalizedEmail });
    if (
      req.organizationAdmin?.type === "sub" &&
      permissions.some((permission) => !req.organizationAdmin.permissions?.includes(permission))
    ) {
      return res.status(403).json({
        success: false,
        code: "ORGANIZATION_PERMISSION_REQUIRED",
        message: "Sub-Admins may only assign permissions they already hold",
      });
    }
    if (req.organizationAdmin?.type === "sub" && !existingUser) {
      return res.status(403).json({ success: false, message: "Only the Organization Main Admin may invite a new account as a Sub-Admin" });
    }
    if (existingUser) {
      const membership = await MembershipModel.findOne({
        user: existingUser._id,
        organization: organizationId,
        status: "active",
      }).lean();
      if (!membership) {
        return res.status(400).json({ success: false, message: "The invited user must have an active membership in this organization" });
      }
      const currentAssignment = await AdminModel.findOne({
        user: existingUser._id,
        organization: organizationId,
        status: { $in: ["active", "pending", "suspended"] },
      }).lean();
      if (currentAssignment) {
        return res.status(409).json({ success: false, message: "This account already has an organization administrator assignment" });
      }
    }
    const duplicate = await InvitationModel.findOne({
      organization: organizationId,
      invitedEmail: normalizedEmail,
      status: "pending",
      expiresAt: { $gt: new Date() },
    }).lean();
    if (duplicate) {
      return res.status(409).json({ success: false, code: "DUPLICATE_SUB_ADMIN_INVITATION", message: "An active invitation already exists for this email" });
    }

    const token = `AVXINV-${randomBytes(24).toString("hex").toUpperCase()}`;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    let invitation;
    try {
      invitation = await InvitationModel.create({
        organization: organizationId,
        invitedUser: existingUser?._id,
        invitedEmail: normalizedEmail,
        invitedName: typeof name === "string" ? name.trim() : "",
        permissions: [...new Set(permissions)],
        tokenHash: invitationHash(token),
        status: "pending",
        expiresAt,
        invitedBy: req.user._id,
      });
      await AuditModel.create({
        admin: req.user._id,
        organization: organizationId,
        action: "subAdmin.invite",
        entityType: "subAdminInvitation",
        entityId: invitation._id,
        previousStatus: null,
        newStatus: "pending",
        fieldsChanged: ["permissions", "invitedEmail"],
      });
      await emailSender({
        to: normalizedEmail,
        subject: "Organization Sub-Admin invitation",
        heading: `Join ${organization?.name || "your organization"} as a Sub-Admin`,
        message: `Your invitation code is ${token}. It expires in 24 hours and can be used only once.`,
        actionText: "Review invitation",
        actionUrl: `${process.env.FRONTEND_URL || ""}/organization/sub-admin/invitations`,
      });
      if (existingUser) {
        await notifications.notifyAfterCommit([{
          recipient: existingUser._id,
          type: "account_security",
          title: "Sub-Admin invitation",
          message: "You received an organization administrator invitation.",
          eventKey: `sub-admin-invite:${invitation._id}`,
        }]);
      }
    } catch (error) {
      logger.error("Sub-Admin invitation error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to create Sub-Admin invitation" });
    }
    return res.status(201).json({
      success: true,
      message: "Sub-Admin invitation created",
      invitation: {
        id: invitation._id,
        invitedEmail: invitation.invitedEmail,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        permissions: invitation.permissions,
      },
    });
  };

  const listSubAdmins = async (req, res) => {
    if (!requireSubAdminManager(req, res)) return;
    const organizationId = req.organizationId;
    const page = Math.max(1, Number(req.query?.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 20)));
    const status = typeof req.query?.status === "string" ? req.query.status : "";
    const filter = { organization: organizationId };
    if (status) {
      if (!["active", "pending", "suspended", "revoked"].includes(status)) {
        return res.status(400).json({ success: false, message: "Invalid Sub-Admin status" });
      }
      filter.status = status;
    }
    const [assignments, total] = await Promise.all([
      AdminModel.find({ ...filter, type: "sub" })
        .populate("user", "name email phone profileImageUrl role isActive")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AdminModel.countDocuments({ ...filter, type: "sub" }),
    ]);
    return res.status(200).json({
      success: true,
      subAdmins: assignments,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  };

  const listInvitations = async (req, res) => {
    if (!requireSubAdminManager(req, res)) return;
    const organizationId = req.organizationId;
    const invitations = await InvitationModel.find({ organization: organizationId })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return res.status(200).json({ success: true, invitations });
  };

  const getSubAdmin = async (req, res) => {
    if (!requireSubAdminManager(req, res)) return;
    if (!mongooseInstance.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid Sub-Admin ID" });
    }
    const assignment = await AdminModel.findOne({
      _id: req.params.id,
      organization: req.organizationId,
      type: "sub",
    }).populate("user", "name email phone profileImageUrl role isActive").lean();
    if (!assignment) return res.status(404).json({ success: false, message: "Sub-Admin not found" });
    return res.status(200).json({ success: true, subAdmin: assignment });
  };

  const updatePermissions = async (req, res) => {
    if (!requireSubAdminManager(req, res)) return;
    if (!mongooseInstance.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid Sub-Admin ID" });
    }
    const { permissions } = req.body || {};
    if (!Array.isArray(permissions) || permissions.some((permission) => !ALL_ORGANIZATION_PERMISSIONS.includes(permission))) {
      return res.status(400).json({ success: false, message: "A valid permissions array is required" });
    }
    if (
      req.organizationAdmin?.type === "sub" &&
      permissions.some((permission) => !req.organizationAdmin.permissions?.includes(permission))
    ) {
      return res.status(403).json({
        success: false,
        code: "ORGANIZATION_PERMISSION_REQUIRED",
        message: "Sub-Admins may only assign permissions they already hold",
      });
    }
    const assignment = await AdminModel.findOne({
      _id: req.params.id,
      organization: req.organizationId,
      type: "sub",
    });
    if (!assignment) return res.status(404).json({ success: false, message: "Sub-Admin not found" });
    const previous = [...assignment.permissions];
    assignment.permissions = [...new Set(permissions)];
    await assignment.save();
    await AuditModel.create({
      admin: req.user._id,
      organization: req.organizationId,
      action: "subAdmin.permission",
      entityType: "subAdmin",
      entityId: assignment._id,
      previousStatus: previous.join(","),
      newStatus: assignment.permissions.join(","),
      fieldsChanged: ["permissions"],
    });
    if (assignment.user) {
      await notifications.notifyAfterCommit([{
        recipient: assignment.user,
        type: "account_security",
        title: "Organization permissions changed",
        message: "Your organization administrator permissions were updated.",
        eventKey: `sub-admin-permission:${assignment._id}:${Date.now()}`,
      }]);
    }
    return res.status(200).json({ success: true, message: "Sub-Admin permissions updated", subAdmin: assignment });
  };

  const setSubAdminStatus = async (req, res) => {
    if (!requireSubAdminManager(req, res)) return;
    if (!mongooseInstance.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid Sub-Admin ID" });
    }
    const { status } = req.body || {};
    if (!["active", "suspended", "revoked"].includes(status)) {
      return res.status(400).json({ success: false, message: "Status must be active, suspended, or revoked" });
    }
    const session = await mongooseInstance.startSession();
    let outcome;
    let notification;
    try {
      await session.withTransaction(async () => {
        const assignment = await inSession(AdminModel.findOne({
          _id: req.params.id,
          organization: req.organizationId,
          type: "sub",
        }), session);
        if (!assignment) {
          outcome = { statusCode: 404, message: "Sub-Admin not found" };
          return;
        }
        const previous = assignment.status;
        let membership = null;
        if (assignment.user) {
          membership = await inSession(
            MembershipModel.findOne({
              user: assignment.user,
              organization: req.organizationId,
            }).select("requestedAccountType status"),
            session
          ).lean();
          if (status === "active" && membership?.status !== "active") {
            outcome = {
              statusCode: 409,
              message: "An active organization membership is required to reactivate this Sub-Admin",
            };
            return;
          }
        }
        const baseRole = assignment.baseRole ||
          (membership?.requestedAccountType === "driver" ? "driver" : "passenger");
        assignment.baseRole = baseRole;
        assignment.status = status;
        await assignment.save({ session });
        if (assignment.user) {
          const userUpdate = status === "active"
            ? {
                $set: {
                  role: "organizationSubAdmin",
                  organization: req.organizationId,
                  organizationMembershipStatus: "active",
                },
              }
            : {
                $set: {
                  role: baseRole,
                  organizationMembershipStatus: membership?.status === "active" ? "active" : "unlinked",
                  ...(membership?.status === "active" ? { organization: req.organizationId } : {}),
                },
                ...(membership?.status !== "active" ? { $unset: { organization: 1 } } : {}),
              };
          await UserModel.findByIdAndUpdate(assignment.user, userUpdate, { session });
          notification = {
            recipient: assignment.user,
            type: "account_security",
            title: "Organization administrator status changed",
            message: `Your organization administrator status changed to ${status}.`,
            eventKey: `sub-admin-status:${assignment._id}:${status}:${Date.now()}`,
          };
        }
        await AuditModel.create([{
          admin: req.user._id,
          organization: req.organizationId,
          action: "subAdmin.status",
          entityType: "subAdmin",
          entityId: assignment._id,
          previousStatus: previous,
          newStatus: status,
          fieldsChanged: ["status"],
        }], { session });
        outcome = { assignment };
      });
    } catch (error) {
      logger.error("Sub-Admin status update error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to update Sub-Admin status" });
    } finally {
      await session.endSession();
    }
    if (outcome?.statusCode) {
      return res.status(outcome.statusCode).json({ success: false, message: outcome.message });
    }
    if (!outcome?.assignment) {
      return res.status(500).json({ success: false, message: "Unable to update Sub-Admin status" });
    }
    if (notification) await notifications.notifyAfterCommit([notification]);
    return res.status(200).json({
      success: true,
      message: `Sub-Admin ${status}`,
      subAdmin: outcome.assignment,
    });
  };

  const revokeSubAdmin = async (req, res) => {
    req.body = { status: "revoked" };
    return setSubAdminStatus(req, res);
  };

  const acceptInvitation = async (req, res) => {
    const token = typeof req.params.token === "string" ? req.params.token.trim() : "";
    const { email, password, confirmPassword } = req.body || {};
    if (!token || typeof email !== "string" || !emailPattern.test(email.trim())) {
      return res.status(400).json({ success: false, message: "Valid invitation token and email are required" });
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (typeof password !== "string" || password !== confirmPassword || !strongPassword.test(password)) {
      return res.status(400).json({ success: false, message: "Matching strong passwords are required" });
    }
    const invitation = await InvitationModel.findOne({
      status: "pending",
      invitedEmail: normalizedEmail,
      expiresAt: { $gt: new Date() },
    }).select("+tokenHash");
    if (!invitation || invitation.status !== "pending") {
      return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_INVITATION", message: "Invalid or expired invitation" });
    }
    if (invitation.invitedEmail !== normalizedEmail) {
      return res.status(400).json({ success: false, code: "INVITATION_EMAIL_MISMATCH", message: "Invitation does not belong to this email address" });
    }
    const expected = Buffer.from(invitation.tokenHash, "hex");
    const provided = Buffer.from(invitationHash(token), "hex");
    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_INVITATION", message: "Invalid or expired invitation" });
    }
    const organization = await OrganizationModel.findById(invitation.organization);
    if (!organization || organization.isActive === false || organization.approvalStatus !== "approved") {
      return res.status(403).json({ success: false, code: "ORGANIZATION_SUSPENDED", message: "Organization is suspended or inactive" });
    }
    const session = await mongooseInstance.startSession();
    let outcome;
    try {
      await session.withTransaction(async () => {
        outcome = undefined;
        let user = await inSession(
          UserModel.findOne({ email: invitation.invitedEmail }),
          session
        );
        if (user?.role === "superAdmin") {
          outcome = "superAdmin";
          return;
        }
        const baseRole = ["user", "passenger", "driver"].includes(user?.role)
          ? user.role
          : "user";
        if (user) {
          const currentMembership = await inSession(
            MembershipModel.findOne({
              user: user._id,
              organization: invitation.organization,
              status: "active",
            }).select("_id"),
            session
          ).lean();
          if (!currentMembership) {
            outcome = "membershipRevoked";
            return;
          }
        }
        const passwordHash = await bcryptLibrary.hash(password, 12);
        if (user) {
          user.password = passwordHash;
          user.role = "organizationSubAdmin";
          user.organization = invitation.organization;
          user.organizationEmailVerified = false;
          user.organizationMembershipStatus = "active";
          user.isActive = true;
        } else {
          user = new UserModel({
            name: invitation.invitedName || "Organization Sub-Admin",
            email: invitation.invitedEmail,
            phone: "",
            password: passwordHash,
            role: "organizationSubAdmin",
            organization: invitation.organization,
            isEmailVerified: true,
            organizationEmailVerified: false,
            organizationMembershipStatus: "active",
            isActive: true,
          });
        }

        const acceptedAt = new Date();
        const claimed = await InvitationModel.findOneAndUpdate(
          {
            _id: invitation._id,
            status: "pending",
            invitedEmail: normalizedEmail,
            tokenHash: invitation.tokenHash,
            expiresAt: { $gt: acceptedAt },
          },
          {
            $set: {
              status: "accepted",
              acceptedBy: user._id,
              acceptedAt,
            },
          },
          { returnDocument: "after", session }
        );
        if (!claimed) {
          outcome = "claimedElsewhere";
          return;
        }

        await user.save({ session });
        await MembershipModel.findOneAndUpdate(
          { user: user._id, organization: invitation.organization },
          { $set: { organizationEmail: user.email, status: "active", emailVerified: false, verificationSource: "admin" } },
          { upsert: true, setDefaultsOnInsert: true, session }
        );
        await AdminModel.findOneAndUpdate(
          { user: user._id, organization: invitation.organization },
          { $set: { type: "sub", status: "active", permissions: invitation.permissions, assignedBy: invitation.invitedBy, baseRole } },
          { upsert: true, setDefaultsOnInsert: true, runValidators: true, session }
        );
        await AuditModel.create([{
          admin: invitation.invitedBy,
          organization: invitation.organization,
          action: "subAdmin.accept",
          entityType: "subAdminInvitation",
          entityId: invitation._id,
          previousStatus: "pending",
          newStatus: "accepted",
          fieldsChanged: ["status", "acceptedBy"],
        }], { session });
        outcome = "accepted";
      });
    } finally {
      await session.endSession();
    }
    if (outcome === "superAdmin") {
      return res.status(403).json({ success: false, message: "A SuperAdmin account cannot be converted into a Sub-Admin" });
    }
    if (outcome === "membershipRevoked") {
      return res.status(409).json({ success: false, message: "Your active organization membership is required to accept this invitation" });
    }
    if (outcome !== "accepted") {
      return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_INVITATION", message: "Invalid or expired invitation" });
    }
    await notifications.notifyAfterCommit([{
      recipient: invitation.invitedBy,
      type: "account_security",
      title: "Sub-Admin invitation accepted",
      message: "An organization Sub-Admin invitation was accepted.",
      eventKey: `sub-admin-accepted:${invitation._id}`,
    }]);
    return res.status(200).json({ success: true, message: "Sub-Admin invitation accepted" });
  };

  const rejectInvitation = async (req, res) => {
    const token = typeof req.params.token === "string" ? req.params.token.trim() : "";
    const { email } = req.body || {};
    if (!token || typeof email !== "string") {
      return res.status(400).json({ success: false, message: "Token and email are required" });
    }
    const invitation = await InvitationModel.findOne({
      status: "pending",
      invitedEmail: email.trim().toLowerCase(),
      expiresAt: { $gt: new Date() },
    }).select("+tokenHash");
    if (!invitation || invitation.status !== "pending") return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_INVITATION", message: "Invalid or expired invitation" });
    if (invitation.invitedEmail !== email.trim().toLowerCase()) {
      return res.status(400).json({ success: false, code: "INVITATION_EMAIL_MISMATCH", message: "Invitation does not belong to this email address" });
    }
    const expected = Buffer.from(invitation.tokenHash, "hex");
    const provided = Buffer.from(invitationHash(token), "hex");
    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_INVITATION", message: "Invalid or expired invitation" });
    }
    const rejectedAt = new Date();
    const session = await mongooseInstance.startSession();
    let rejected = false;
    try {
      await session.withTransaction(async () => {
        rejected = false;
        const claimed = await InvitationModel.findOneAndUpdate(
          {
            _id: invitation._id,
            status: "pending",
            invitedEmail: email.trim().toLowerCase(),
            tokenHash: invitation.tokenHash,
            expiresAt: { $gt: rejectedAt },
          },
          { $set: { status: "rejected" } },
          { returnDocument: "after", session }
        );
        if (!claimed) return;
        await AuditModel.create([{
          admin: invitation.invitedBy,
          organization: invitation.organization,
          action: "subAdmin.reject",
          entityType: "subAdminInvitation",
          entityId: invitation._id,
          previousStatus: "pending",
          newStatus: "rejected",
          fieldsChanged: ["status"],
        }], { session });
        rejected = true;
      });
    } finally {
      await session.endSession();
    }
    if (!rejected) {
      return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_INVITATION", message: "Invalid or expired invitation" });
    }
    return res.status(200).json({ success: true, message: "Invitation rejected" });
  };

  return {
    getPermissions,
    inviteSubAdmin,
    listSubAdmins,
    listInvitations,
    getSubAdmin,
    updatePermissions,
    setSubAdminStatus,
    revokeSubAdmin,
    acceptInvitation,
    rejectInvitation,
  };
};
