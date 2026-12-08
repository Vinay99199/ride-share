import Organization from "../models/Organization.js";
import OrganizationAdmin from "../models/OrganizationAdmin.js";
import OrganizationMembership from "../models/OrganizationMembership.js";
import { ALL_ORGANIZATION_PERMISSIONS } from "../permissions/organizationPermissions.js";

export const createRequireOrganizationAdmin = ({
  OrganizationModel = Organization,
  AdminModel = OrganizationAdmin,
  MembershipModel = OrganizationMembership,
  logger = console,
} = {}) => async (req, res, next) => {
  if (req.user?.role === "superAdmin") return next();
  if (!["organizationAdmin", "organizationSubAdmin"].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: "Organization administrator access required" });
  }
  try {
    let assignment = await AdminModel.findOne({
      user: req.user._id,
      status: "active",
      organization: req.user.organization,
    }).lean();
    if (!assignment && req.user.role === "organizationAdmin" && req.user.organization) {
      const legacyMain = await OrganizationModel.findOne({
        _id: req.user.organization,
        adminId: req.user._id,
        $or: [
          { approvalStatus: "approved" },
          { approvalStatus: { $exists: false } },
        ],
        isActive: { $ne: false },
      }).lean();
      if (legacyMain) {
        assignment = await AdminModel.findOneAndUpdate(
          { user: req.user._id, organization: req.user.organization },
          { $set: { type: "main", status: "active", permissions: [], assignedBy: req.user._id } },
          { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
        ).lean();
      }
    }
    if (!assignment) {
      return res.status(403).json({ success: false, code: "ORGANIZATION_ADMIN_REVOKED", message: "Organization administrator access is inactive or revoked" });
    }
    const organization = await OrganizationModel.findById(assignment.organization)
      .select("isActive approvalStatus")
      .lean();
    if (!organization || organization.isActive === false || organization.approvalStatus !== "approved") {
      return res.status(403).json({ success: false, code: "ORGANIZATION_SUSPENDED", message: "Organization is suspended or inactive" });
    }
    if (assignment.type === "sub") {
      const membership = await MembershipModel.findOne({
        user: req.user._id,
        organization: assignment.organization,
        status: "active",
      }).select("_id").lean();
      if (!membership) {
        return res.status(403).json({
          success: false,
          code: "ORGANIZATION_MEMBERSHIP_REQUIRED",
          message: "An active organization membership is required for Sub-Admin access",
        });
      }
    }
    req.organizationAdmin = assignment;
    req.organizationId = assignment.organization;
    return next();
  } catch (error) {
    logger.error("Organization admin authorization error:", error.message);
    return res.status(503).json({ success: false, message: "Unable to verify organization administrator access" });
  }
};

export const createRequireOrganizationPermission = (permission) => ({
  OrganizationModel = Organization,
  AdminModel = OrganizationAdmin,
  MembershipModel = OrganizationMembership,
} = {}) => async (req, res, next) => {
  if (req.user?.role === "superAdmin") return next();
  if (!ALL_ORGANIZATION_PERMISSIONS.includes(permission)) {
    return res.status(500).json({ success: false, message: "Invalid organization permission configuration" });
  }
  if (!req.organizationAdmin) {
    return res.status(403).json({ success: false, message: "Organization administrator scope was not established" });
  }
  if (req.organizationAdmin.type === "main") return next();
  if (!req.organizationAdmin.permissions?.includes(permission)) {
    return res.status(403).json({ success: false, code: "ORGANIZATION_PERMISSION_REQUIRED", message: `Organization permission required: ${permission}` });
  }
  return next();
};

const requireOrganizationAdmin = createRequireOrganizationAdmin();
export default requireOrganizationAdmin;
