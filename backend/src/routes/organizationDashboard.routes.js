import express from "express";
import rateLimit from "express-rate-limit";
import protect from "../middleware/auth.middleware.js";
import requireOrganizationAdmin, { createRequireOrganizationPermission } from "../middleware/organizationAdmin.middleware.js";
import { createOrganizationDashboardController } from "../controllers/organizationDashboard.controller.js";
import { ORGANIZATION_PERMISSIONS } from "../permissions/organizationPermissions.js";
import { reviewDriverApplication } from "../controllers/admin.controller.js";
import notificationService from "../services/notification.service.js";
import { createOrganizationOfficialEmailChangeController } from "../controllers/organizationOfficialEmailChange.controller.js";
import { createOrganizationMembershipController } from "../controllers/organizationMembership.controller.js";

const router = express.Router();
const controller = createOrganizationDashboardController({
  notifications: notificationService,
});
const officialEmailChange = createOrganizationOfficialEmailChangeController();
const membership = createOrganizationMembershipController({ notifications: notificationService });
const permission = (value) => createRequireOrganizationPermission(value)();
const anyPermission = (...values) => (req, res, next) => {
  if (
    req.user?.role === "superAdmin" ||
    req.organizationAdmin?.type === "main" ||
    values.some((value) => req.organizationAdmin?.permissions?.includes(value))
  ) return next();
  return res.status(403).json({
    success: false,
    code: "ORGANIZATION_PERMISSION_REQUIRED",
    message: `Organization permission required: ${values.join(" or ")}`,
  });
};
const officialEmailChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many official email change attempts. Try again later." },
});

router.use(protect, requireOrganizationAdmin);

router.get("/official-email-change", officialEmailChange.getStatus);
router.post("/official-email-change", officialEmailChangeLimiter, officialEmailChange.requestChange);
router.post("/official-email-change/:changeId/resend", officialEmailChangeLimiter, officialEmailChange.resendOtp);
router.post("/official-email-change/:changeId/verify", officialEmailChangeLimiter, officialEmailChange.verifyChange);
router.get("/dashboard/overview", permission(ORGANIZATION_PERMISSIONS.ANALYTICS_VIEW), controller.overview);
router.get("/dashboard/analytics", permission(ORGANIZATION_PERMISSIONS.REPORTS_VIEW), controller.analytics);
router.get("/members", permission(ORGANIZATION_PERMISSIONS.MEMBERS_VIEW), controller.members);
router.get("/members/:memberId", permission(ORGANIZATION_PERMISSIONS.MEMBERS_VIEW), controller.memberDetails);
router.get(
  "/memberships/:membershipId/history",
  anyPermission(
    ORGANIZATION_PERMISSIONS.MEMBERS_VIEW,
    ORGANIZATION_PERMISSIONS.MEMBERSHIP_REQUESTS_VIEW
  ),
  membership.membershipHistory
);
router.patch("/members/:memberId/membership", permission(ORGANIZATION_PERMISSIONS.MEMBERS_MANAGE), controller.updateMemberMembership);
router.get("/membership-requests", permission(ORGANIZATION_PERMISSIONS.MEMBERSHIP_REQUESTS_VIEW), membership.listRequests);
router.patch("/membership-requests/:membershipId", permission(ORGANIZATION_PERMISSIONS.MEMBERSHIP_REQUESTS_MANAGE), membership.decideRequest);
router.post("/membership-code/rotate", permission(ORGANIZATION_PERMISSIONS.MEMBERSHIP_CODE_MANAGE), membership.rotateCode);
router.delete("/membership-code", permission(ORGANIZATION_PERMISSIONS.MEMBERSHIP_CODE_MANAGE), membership.revokeCode);
router.get("/drivers", permission(ORGANIZATION_PERMISSIONS.DRIVERS_VIEW), controller.drivers);
router.patch("/drivers/:applicationId/review", permission(ORGANIZATION_PERMISSIONS.DRIVERS_REVIEW), reviewDriverApplication);
router.get("/rides", permission(ORGANIZATION_PERMISSIONS.RIDES_VIEW), controller.rides);
router.get("/rides/:rideId", permission(ORGANIZATION_PERMISSIONS.RIDES_VIEW), controller.rideDetails);
router.get("/bookings", permission(ORGANIZATION_PERMISSIONS.BOOKINGS_VIEW), controller.bookings);
router.get("/complaints", permission(ORGANIZATION_PERMISSIONS.COMPLAINTS_VIEW), controller.complaints);
router.patch("/complaints/:complaintId", permission(ORGANIZATION_PERMISSIONS.COMPLAINTS_RESOLVE), controller.updateComplaint);
router.get("/reviews", permission(ORGANIZATION_PERMISSIONS.REVIEWS_VIEW), controller.reviews);
router.get(
  "/settings",
  anyPermission(
    ORGANIZATION_PERMISSIONS.ORGANIZATION_SETTINGS_VIEW,
    ORGANIZATION_PERMISSIONS.MEMBERSHIP_CODE_MANAGE
  ),
  controller.settings
);
router.patch("/settings", permission(ORGANIZATION_PERMISSIONS.ORGANIZATION_SETTINGS_UPDATE), controller.updateSettings);
router.get("/audit-logs", permission(ORGANIZATION_PERMISSIONS.AUDIT_VIEW), controller.auditLogs);
router.get("/reports/export", permission(ORGANIZATION_PERMISSIONS.ANALYTICS_EXPORT), controller.csvExport);

export default router;
