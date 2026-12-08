import express from "express";
import protect from "../middleware/auth.middleware.js";
import {
  applyForDriver,
  getMyDriverApplication,
  listMyDriverApplications,
} from "../controllers/driverApplication.controller.js";
import requireDriverAccount from "../middleware/driverAccount.middleware.js";

const router = express.Router();

router.get("/me", protect, requireDriverAccount, getMyDriverApplication);
router.get("/history", protect, requireDriverAccount, listMyDriverApplications);
router.post("/apply", protect, requireDriverAccount, applyForDriver);

export default router;
