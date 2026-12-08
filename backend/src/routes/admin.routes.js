
import express from "express";
import rateLimit from "express-rate-limit";
import protect from "../middleware/auth.middleware.js";
import admin from "../middleware/admin.middleware.js";
import {
  getPendingDriverApplications,
  reviewDriverApplication,
} from "../controllers/admin.controller.js";
import {
  listPendingVerifications,
  reviewVerification,
} from "../controllers/identityVerification.controller.js";
import {
  getOrganization,
  getRideDetails,
  getBookingDetails,
  getUser,
  getAnalytics,
  listAuditLogs,
  listBookings,
  listDashboardStats,
  listDriverApplications,
  listIdentityVerifications,
  listOrganizations,
  listRatings,
  listReports,
  listRides,
  listUsers,
  reviewReport,
  setUserActiveStatus,
  setUserRole,
  transferOrganizationMainAdmin,
  updateOrganization,
  verifyOrganizationDomain,
} from "../controllers/adminPanel.controller.js";
import requireSuperAdmin from "../middleware/superAdmin.middleware.js";
import { createOrganizationOnboardingController } from "../controllers/organizationOnboarding.controller.js";
import { createPlatformOrganizationSetupController } from "../controllers/platformOrganizationSetup.controller.js";
import notificationService from "../services/notification.service.js";

const router = express.Router();
const onboarding = createOrganizationOnboardingController();
const organizationSetup = createPlatformOrganizationSetupController({
  notifications: notificationService,
});
const organizationSetupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many organization setup attempts. Try again later." },
});

router.get("/dashboard/stats", protect, admin, listDashboardStats);
router.get("/analytics", protect, admin, getAnalytics);

router.get("/users", protect, admin, listUsers);
router.get("/users/:userId", protect, admin, getUser);
router.patch("/users/:userId/status", protect, admin, setUserActiveStatus);
router.patch(
  "/users/:userId/role",
  protect,
  admin,
  requireSuperAdmin,
  setUserRole
);
router.post(
  "/organization-setup",
  protect,
  admin,
  requireSuperAdmin,
  organizationSetupLimiter,
  organizationSetup.createSetup
);
router.post(
  "/organization-setup/:setupId/resend",
  protect,
  admin,
  requireSuperAdmin,
  organizationSetupLimiter,
  organizationSetup.resendOtp
);
router.post(
  "/organization-setup/:setupId/verify-email",
  protect,
  admin,
  requireSuperAdmin,
  organizationSetupLimiter,
  organizationSetup.verifyEmail
);
router.post(
  "/organizations/:organizationId/access-code/reissue",
  protect,
  admin,
  requireSuperAdmin,
  organizationSetupLimiter,
  organizationSetup.createReissue
);

router.get("/organizations", protect, admin, listOrganizations);
router.get("/organizations/:organizationId", protect, admin, getOrganization);
router.patch(
  "/organizations/:organizationId",
  protect,
  admin,
  requireSuperAdmin,
  updateOrganization
);
router.patch(
  "/organizations/:organizationId/main-admin",
  protect,
  admin,
  requireSuperAdmin,
  transferOrganizationMainAdmin
);
router.patch(
  "/organizations/:organizationId/domain-verification",
  protect,
  admin,
  requireSuperAdmin,
  verifyOrganizationDomain
);
router.get("/organization-applications/statistics", protect, admin, requireSuperAdmin, onboarding.organizationStatistics);
router.get("/organization-applications", protect, admin, requireSuperAdmin, onboarding.listApplications);
router.get("/organization-applications/:applicationId", protect, admin, requireSuperAdmin, onboarding.getApplication);
router.post("/organizations/:organizationId/domains", protect, admin, requireSuperAdmin, onboarding.manageDomain);
router.patch("/organizations/:organizationId/suspension", protect, admin, requireSuperAdmin, onboarding.setOrganizationSuspension);
router.post("/organizations/:organizationId/main-admin/revoke", protect, admin, requireSuperAdmin, onboarding.revokeMainAdmin);

router.get("/driver-applications", protect, admin, listDriverApplications);
router.get(
  "/identity-verifications",
  protect,
  admin,
  requireSuperAdmin,
  listIdentityVerifications
);
router.get("/rides", protect, admin, listRides);
router.get("/rides/:rideId", protect, admin, getRideDetails);
router.get("/bookings", protect, admin, listBookings);
router.get("/bookings/:bookingId", protect, admin, getBookingDetails);
router.get("/reports", protect, admin, listReports);
router.patch("/reports/:reportId", protect, admin, reviewReport);
router.get("/ratings", protect, admin, listRatings);
router.get("/audit-logs", protect, admin, listAuditLogs);

router.get(
  "/driver-applications/pending",
  protect,
  admin,
  getPendingDriverApplications
);

router.patch(
  "/driver-applications/:applicationId/review",
  protect,
  admin,
  reviewDriverApplication
);

router.get(
  "/identity-verifications/pending",
  protect,
  admin,
  requireSuperAdmin,
  listPendingVerifications
);

router.patch(
  "/identity-verifications/:verificationId/review",
  protect,
  admin,
  requireSuperAdmin,
  reviewVerification
);

export default router;
