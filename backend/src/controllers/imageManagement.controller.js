import { randomUUID } from "node:crypto";
import User from "../models/User.js";
import Organization from "../models/Organization.js";
import { cloudinaryService, imageSha256 } from "../services/cloudinary.service.js";

const imageTypeFor = (file) => {
  if (!file?.buffer?.length) return null;
  const bytes = file.buffer;
  if (
    file.mimetype === "image/jpeg" &&
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) return "image/jpeg";
  if (
    file.mimetype === "image/png" &&
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) return "image/png";
  if (
    file.mimetype === "image/webp" &&
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) return "image/webp";
  return null;
};

const authorizePersonalImage = (req, res) => {
  if (
    req.user?.role === "superAdmin" &&
    req.user?.mfaEnabled === true &&
    req.mfaVerified !== true
  ) {
    res.status(403).json({ success: false, message: "Verified Platform Owner access is required" });
    return false;
  }
  return true;
};

const isCloudinaryConfigurationError = (error) =>
  error?.code === "CLOUDINARY_NOT_CONFIGURED";

const reportStorageError = (res, error, logger, action) => {
  if (isCloudinaryConfigurationError(error)) {
    return res.status(503).json({
      success: false,
      message: "Image storage is not configured. Contact AVONEX support.",
    });
  }
  logger.error(`${action} failed:`, error instanceof Error ? error.name : "UnknownError");
  return res.status(error?.code?.startsWith("CLOUDINARY_") ? 502 : 500).json({
    success: false,
    message: `${action} failed. Please try again.`,
  });
};

export const createImageManagementController = ({
  UserModel = User,
  OrganizationModel = Organization,
  storage = cloudinaryService,
  logger = console,
  idGenerator = randomUUID,
} = {}) => {
  const uploadPersonalImage = async (req, res) => {
    if (!authorizePersonalImage(req, res)) return;
    if (!imageTypeFor(req.file)) {
      return res.status(400).json({
        success: false,
        message: "The image contents do not match a supported JPG, PNG, or WebP file",
      });
    }
    const imageHash = imageSha256(req.file.buffer);
    const user = await UserModel.findById(req.user._id).select(
      "+profileImagePublicId +profileImageHash"
    );
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (user.profileImageHash === imageHash && user.profileImageUrl) {
      return res.status(200).json({
        success: true,
        message: "This profile photo is already in use",
        profileImageUrl: user.profileImageUrl,
      });
    }

    let uploaded;
    try {
      uploaded = await storage.uploadImage({
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        folder: "avonex/profile-photos",
        publicId: `${String(user._id)}/${idGenerator()}`,
      });
    } catch (error) {
      return reportStorageError(res, error, logger, "Profile photo upload");
    }

    const previousPublicId = user.profileImagePublicId;
    user.profileImageUrl = uploaded.url;
    user.profileImagePublicId = uploaded.publicId;
    user.profileImageHash = imageHash;
    try {
      await user.save();
    } catch (error) {
      try {
        await storage.deleteImage(uploaded.publicId);
      } catch (cleanupError) {
        logger.error("Uncommitted profile photo cleanup failed:", cleanupError instanceof Error ? cleanupError.name : "UnknownError");
      }
      logger.error("Profile photo database update failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(500).json({ success: false, message: "Unable to save profile photo" });
    }
    let cleanupWarning = false;
    if (previousPublicId) {
      try {
        await storage.deleteImage(previousPublicId);
      } catch (error) {
        cleanupWarning = true;
        logger.error("Replaced profile photo cleanup failed:", error instanceof Error ? error.name : "UnknownError");
      }
    }
    return res.status(200).json({
      success: true,
      message: cleanupWarning
        ? "Profile photo updated, but the previous image could not be cleaned up."
        : "Profile photo updated",
      cleanupWarning,
      profileImageUrl: user.profileImageUrl,
    });
  };

  const removePersonalImage = async (req, res) => {
    if (!authorizePersonalImage(req, res)) return;
    const user = await UserModel.findById(req.user._id).select(
      "+profileImagePublicId +profileImageHash"
    );
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    const previousPublicId = user.profileImagePublicId;
    user.profileImageUrl = undefined;
    user.profileImagePublicId = undefined;
    user.profileImageHash = undefined;
    try {
      await user.save();
    } catch (error) {
      logger.error("Profile photo removal database update failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(500).json({ success: false, message: "Unable to remove profile photo" });
    }
    let cleanupWarning = false;
    if (previousPublicId) {
      try {
        await storage.deleteImage(previousPublicId);
      } catch (error) {
        cleanupWarning = true;
        logger.error("Removed profile photo cleanup failed:", error instanceof Error ? error.name : "UnknownError");
      }
    }
    return res.status(200).json({
      success: true,
      message: cleanupWarning
        ? "Profile photo removed, but its Cloudinary asset could not be cleaned up."
        : "Profile photo removed",
      cleanupWarning,
      profileImageUrl: "",
    });
  };

  const authorizeOrganizationLogo = (req, res) => {
    if (req.organizationAdmin?.type !== "main") {
      res.status(403).json({
        success: false,
        code: "ORGANIZATION_MAIN_ADMIN_REQUIRED",
        message: "Only the organization Main Admin can manage its logo",
      });
      return false;
    }
    return true;
  };

  const uploadOrganizationLogo = async (req, res) => {
    if (!authorizeOrganizationLogo(req, res)) return;
    if (!imageTypeFor(req.file)) {
      return res.status(400).json({
        success: false,
        message: "The image contents do not match a supported JPG, PNG, or WebP file",
      });
    }
    const imageHash = imageSha256(req.file.buffer);
    const organization = await OrganizationModel.findById(req.organizationId).select(
      "+logoPublicId +logoHash"
    );
    if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
    if (organization.logoHash === imageHash && organization.logoUrl) {
      return res.status(200).json({
        success: true,
        message: "This organization logo is already in use",
        logoUrl: organization.logoUrl,
      });
    }

    let uploaded;
    try {
      uploaded = await storage.uploadImage({
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        folder: "avonex/organization-logos",
        publicId: `${String(organization._id)}/${idGenerator()}`,
      });
    } catch (error) {
      return reportStorageError(res, error, logger, "Organization logo upload");
    }

    const previousPublicId = organization.logoPublicId;
    organization.logoUrl = uploaded.url;
    organization.logoPublicId = uploaded.publicId;
    organization.logoHash = imageHash;
    try {
      await organization.save();
    } catch (error) {
      try {
        await storage.deleteImage(uploaded.publicId);
      } catch (cleanupError) {
        logger.error("Uncommitted organization logo cleanup failed:", cleanupError instanceof Error ? cleanupError.name : "UnknownError");
      }
      logger.error("Organization logo database update failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(500).json({ success: false, message: "Unable to save organization logo" });
    }
    let cleanupWarning = false;
    if (previousPublicId) {
      try {
        await storage.deleteImage(previousPublicId);
      } catch (error) {
        cleanupWarning = true;
        logger.error("Replaced organization logo cleanup failed:", error instanceof Error ? error.name : "UnknownError");
      }
    }
    return res.status(200).json({
      success: true,
      message: cleanupWarning
        ? "Organization logo updated, but the previous image could not be cleaned up."
        : "Organization logo updated",
      cleanupWarning,
      logoUrl: organization.logoUrl,
    });
  };

  const removeOrganizationLogo = async (req, res) => {
    if (!authorizeOrganizationLogo(req, res)) return;
    const organization = await OrganizationModel.findById(req.organizationId).select(
      "+logoPublicId +logoHash"
    );
    if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
    const previousPublicId = organization.logoPublicId;
    organization.logoUrl = "";
    organization.logoPublicId = undefined;
    organization.logoHash = undefined;
    try {
      await organization.save();
    } catch (error) {
      logger.error("Organization logo removal database update failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(500).json({ success: false, message: "Unable to remove organization logo" });
    }
    let cleanupWarning = false;
    if (previousPublicId) {
      try {
        await storage.deleteImage(previousPublicId);
      } catch (error) {
        cleanupWarning = true;
        logger.error("Removed organization logo cleanup failed:", error instanceof Error ? error.name : "UnknownError");
      }
    }
    return res.status(200).json({
      success: true,
      message: cleanupWarning
        ? "Organization logo removed, but its Cloudinary asset could not be cleaned up."
        : "Organization logo removed",
      cleanupWarning,
      logoUrl: "",
    });
  };

  return {
    uploadPersonalImage,
    removePersonalImage,
    uploadOrganizationLogo,
    removeOrganizationLogo,
  };
};
