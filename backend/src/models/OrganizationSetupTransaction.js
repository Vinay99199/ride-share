import mongoose from "mongoose";

const organizationSetupTransactionSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    operation: { type: String, enum: ["create", "reissue"], required: true },
    status: {
      type: String,
      enum: ["otp_pending", "processing", "delivery_pending", "completed"],
      default: "otp_pending",
      required: true,
    },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: "Organization" },
    organizationName: { type: String, trim: true, maxlength: 120 },
    organizationType: { type: String, trim: true, maxlength: 80 },
    officialEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    officialDomain: { type: String, lowercase: true, trim: true, maxlength: 253 },
    website: { type: String, trim: true, maxlength: 2048 },
    country: { type: String, trim: true, maxlength: 100 },
    state: { type: String, trim: true, maxlength: 100 },
    city: { type: String, trim: true, maxlength: 100 },
    address: { type: String, trim: true, maxlength: 500 },
    description: { type: String, trim: true, maxlength: 2000 },
    adminName: { type: String, trim: true, maxlength: 120 },
    adminPhone: { type: String, trim: true, maxlength: 30 },
    representativeEmail: { type: String, lowercase: true, trim: true, maxlength: 254 },
    otpHash: { type: String, select: false },
    otpAttempts: { type: Number, default: 0, min: 0, select: false },
    otpExpiresAt: { type: Date },
    otpSentAt: { type: Date },
    verifiedAt: { type: Date },
  },
  { timestamps: true }
);

organizationSetupTransactionSchema.index({ owner: 1, status: 1, createdAt: -1 });
organizationSetupTransactionSchema.index({ otpExpiresAt: 1 }, { expireAfterSeconds: 86400 });

export default mongoose.model(
  "OrganizationSetupTransaction",
  organizationSetupTransactionSchema
);
