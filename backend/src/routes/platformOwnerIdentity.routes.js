import express from "express";
import protect from "../middleware/auth.middleware.js";
import requireSuperAdmin from "../middleware/superAdmin.middleware.js";
import { createPlatformOwnerIdentityController } from "../controllers/platformOwnerIdentity.controller.js";

const router = express.Router();
const controller = createPlatformOwnerIdentityController();

router.use(protect, requireSuperAdmin);
router.get("/", controller.getStatus);

export default router;
