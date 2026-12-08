import express from "express";
import {
  getMyOrganization,
  getOrganization,
  listOrganizations,
} from "../controllers/organization.controller.js";
import protect from "../middleware/auth.middleware.js";
import rateLimit from "express-rate-limit";
import { createOrganizationOnboardingController } from "../controllers/organizationOnboarding.controller.js";
import { createPlatformOrganizationSetupController } from "../controllers/platformOrganizationSetup.controller.js";
import { createOrganizationMembershipController } from "../controllers/organizationMembership.controller.js";

const router = express.Router();
const onboarding = createOrganizationOnboardingController();
const platformSetup = createPlatformOrganizationSetupController();
const membershipController = createOrganizationMembershipController();
const publicLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many organization requests. Please try again later." },
});
const organizationLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many organization sign-in attempts. Try again later." },
});
const organizationOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many organization OTP attempts. Try again later." },
});

router.get("/", listOrganizations);
router.get("/me", protect, getMyOrganization);
router.post("/membership-code/validate", protect, publicLimiter, membershipController.validateCode);
router.get("/membership/me", protect, membershipController.myMembership);
router.post("/membership-requests", protect, publicLimiter, membershipController.requestMembership);
router.post("/login", organizationLoginLimiter, platformSetup.requestOrganizationLoginOtp);
router.post("/login/verify-otp", organizationOtpLimiter, platformSetup.verifyOrganizationLoginOtp);
router.post("/login/resend-otp", organizationOtpLimiter, platformSetup.resendOrganizationLoginOtp);
router.post("/legacy-login", organizationLoginLimiter, onboarding.loginOrganization);
router.post("/activation/validate", publicLimiter, onboarding.validateActivation);
router.post("/activation/activate", publicLimiter, onboarding.activateMainAdmin);
router.get("/:organizationId", getOrganization);

export default router;
