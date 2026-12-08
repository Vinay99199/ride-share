import mongoose from "mongoose";

const organizationLoginOtpSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    intendedEmail: { type: String, required: true, lowercase: true, trim: true },
    otpHash: { type: String, required: true, select: false },
    expiresAt: { type: Date, required: true },
    lastSentAt: { type: Date, required: true },
    attempts: { type: Number, default: 0, min: 0, required: true },
    active: { type: Boolean, default: true, required: true },
    usedAt: { type: Date },
    invalidatedAt: { type: Date },
  },
  { timestamps: true }
);

organizationLoginOtpSchema.index(
  { organization: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);
organizationLoginOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("OrganizationLoginOtp", organizationLoginOtpSchema);
