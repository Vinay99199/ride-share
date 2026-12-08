import Organization from "../models/Organization.js";
import OrganizationMembership from "../models/OrganizationMembership.js";

export const createRequireOrganizationMembership = ({
  OrganizationModel = Organization,
  MembershipModel = OrganizationMembership,
  logger = console,
} = {}) => async (req, res, next) => {
  if (["organizationAdmin", "superAdmin"].includes(req.user?.role)) return next();

  try {
    let membership = await MembershipModel.findOne({
      user: req.user._id,
      status: "active",
    }).lean();

    if (!membership && req.user.organization && req.user.isEmailVerified) {
      membership = await MembershipModel.findOne({
        user: req.user._id,
        organization: req.user.organization,
        status: "active",
      }).lean();
    }

    if (!membership) {
      return res.status(403).json({
        success: false,
        code: "ORGANIZATION_MEMBERSHIP_REQUIRED",
        message: "An active organization membership is required for this feature.",
      });
    }

    const organization = await OrganizationModel.findById(membership.organization)
      .select("isActive approvalStatus")
      .lean();
    if (
      !organization ||
      organization.isActive === false ||
      (organization.approvalStatus &&
        organization.approvalStatus !== "approved")
    ) {
      return res.status(403).json({
        success: false,
        code: "ORGANIZATION_MEMBERSHIP_REQUIRED",
        message: "An active organization membership is required for this feature.",
      });
    }

    req.organizationMembership = membership;
    return next();
  } catch (error) {
    logger.error("Organization membership authorization error:", error.message);
    return res.status(503).json({
      success: false,
      message: "Unable to verify organization membership",
    });
  }
};

const requireOrganizationMembership = createRequireOrganizationMembership();
export default requireOrganizationMembership;
