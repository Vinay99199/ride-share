import express from "express";
import rateLimit from "express-rate-limit";
import { createImageManagementController } from "../controllers/imageManagement.controller.js";
import protect from "../middleware/auth.middleware.js";
import requireOrganizationAdmin from "../middleware/organizationAdmin.middleware.js";
import { parseImageUpload } from "../middleware/imageUpload.middleware.js";

const router = express.Router();
const controller = createImageManagementController();
const imageLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many image changes. Please try again later." },
});

router.use(protect, imageLimiter);
router.post("/profile", parseImageUpload, controller.uploadPersonalImage);
router.delete("/profile", controller.removePersonalImage);
router.post("/organization-logo", requireOrganizationAdmin, parseImageUpload, controller.uploadOrganizationLogo);
router.delete("/organization-logo", requireOrganizationAdmin, controller.removeOrganizationLogo);

export default router;
