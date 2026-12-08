import express from "express";
import protect from "../middleware/auth.middleware.js";
import requireOrganizationAdmin from "../middleware/organizationAdmin.middleware.js";
import { createRequireOrganizationPermission } from "../middleware/organizationAdmin.middleware.js";
import { createOrganizationAdminController } from "../controllers/organizationAdmin.controller.js";
import { ORGANIZATION_PERMISSIONS } from "../permissions/organizationPermissions.js";
import rateLimit from "express-rate-limit";

const router = express.Router();
const controller = createOrganizationAdminController();
const permission = (value) => createRequireOrganizationPermission(value)();

const invitationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many invitation attempts. Please try again later." },
});

router.post("/invitations/:token/accept", invitationLimiter, controller.acceptInvitation);
router.post("/invitations/:token/reject", invitationLimiter, controller.rejectInvitation);

router.use(protect, requireOrganizationAdmin);
router.get("/permissions", controller.getPermissions);
router.get("/sub-admins", permission(ORGANIZATION_PERMISSIONS.SUB_ADMINS_MANAGE), controller.listSubAdmins);
router.post("/sub-admins/invite", permission(ORGANIZATION_PERMISSIONS.SUB_ADMINS_MANAGE), controller.inviteSubAdmin);
router.get("/sub-admins/:id", permission(ORGANIZATION_PERMISSIONS.SUB_ADMINS_MANAGE), controller.getSubAdmin);
router.patch("/sub-admins/:id/permissions", permission(ORGANIZATION_PERMISSIONS.SUB_ADMINS_MANAGE), controller.updatePermissions);
router.patch("/sub-admins/:id/status", permission(ORGANIZATION_PERMISSIONS.SUB_ADMINS_MANAGE), controller.setSubAdminStatus);
router.delete("/sub-admins/:id", permission(ORGANIZATION_PERMISSIONS.SUB_ADMINS_MANAGE), controller.revokeSubAdmin);
router.get("/invitations", permission(ORGANIZATION_PERMISSIONS.SUB_ADMINS_MANAGE), controller.listInvitations);

export default router;
