import User from "../models/User.js";
import PlatformBootstrap from "../models/PlatformBootstrap.js";

const sendError = (res, status, message) =>
  res.status(status).json({ success: false, message });

export const createPlatformOwnerIdentityController = ({
  UserModel = User,
  BootstrapModel = PlatformBootstrap,
  logger = console,
} = {}) => {
  const loadBootstrapOwner = async () => {
    const bootstrap = await BootstrapModel.findById("super-admin")
      .select("owner")
      .lean();
    if (!bootstrap?.owner) return null;
    return UserModel.findById(bootstrap.owner)
      .select("name role verificationStatus +identityVerification")
      .lean();
  };

  const authorizeBootstrapOwner = async (req) => {
    if (req.user?.role !== "superAdmin") return null;
    const owner = await loadBootstrapOwner();
    if (
      !owner ||
      owner.role !== "superAdmin" ||
      String(owner._id) !== String(req.user._id)
    ) {
      return null;
    }
    return owner;
  };

  const getStatus = async (req, res) => {
    try {
      const owner = await authorizeBootstrapOwner(req);
      if (!owner) return sendError(res, 403, "Platform Owner access required");
      const verification = owner.identityVerification || {};
      return res.status(200).json({
        success: true,
        verification: {
          status: owner.verificationStatus,
          legalName: verification.legalName || null,
          documentType: verification.documentType || null,
          documentLast4: verification.documentLast4 || null,
          submittedAt: verification.submittedAt || null,
          reviewedAt: verification.reviewedAt || null,
          verificationMethod: verification.verificationMethod || null,
          ownerAttestedAt: verification.ownerAttestedAt || null,
          ownerAttestationPolicyVersion:
            verification.ownerAttestationPolicyVersion || null,
        },
      });
    } catch (error) {
      logger.error(
        "Platform Owner identity status lookup failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return sendError(res, 500, "Unable to fetch Platform Owner identity status");
    }
  };

  return { getStatus };
};
