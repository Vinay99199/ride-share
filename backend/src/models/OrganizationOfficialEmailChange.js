import mongoose from "mongoose";

const organizationOfficialEmailChangeSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    oldEmail: { type: String, required: true, lowercase: true, trim: true },
    newEmail: { type: String, lowercase: true, trim: true, unique: true, sparse: true },
    status: {
      type: String,
      enum: ["delivery_pending", "otp_pending", "processing", "completed", "expired"],
      required: true,
    },
    otpHash: { type: String, select: false },
    otpAttempts: { type: Number, min: 0, default: 0, select: false },
    otpExpiresAt: { type: Date, index: { expires: 0 } },
    otpSentAt: { type: Date },
    completedAt: { type: Date },
  },
  { timestamps: true }
);

organizationOfficialEmailChangeSchema.index({ organization: 1 }, { unique: true });

export default mongoose.model(
  "OrganizationOfficialEmailChange",
  organizationOfficialEmailChangeSchema
);
