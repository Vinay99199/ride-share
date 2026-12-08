import mongoose from "mongoose";

const organizationMembershipSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    organizationEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },
    requestedAccountType: {
      type: String,
      enum: ["passenger", "driver"],
      default: "passenger",
    },
    requestedAt: { type: Date },
    reviewedAt: { type: Date },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    rejectionReason: { type: String, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: ["pending", "active", "rejected", "suspended", "unlinked"],
      default: "pending",
      required: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
      required: true,
    },
    verificationSource: {
      type: String,
      enum: ["domain_otp", "legacy", "admin", "none", "membership_code"],
      default: "domain_otp",
      required: true,
    },
  },
  { timestamps: true }
);

organizationMembershipSchema.index(
  { user: 1, organization: 1 },
  { unique: true }
);
organizationMembershipSchema.index({ organizationEmail: 1 });
organizationMembershipSchema.index({ organization: 1, status: 1, emailVerified: 1 });
organizationMembershipSchema.index({ user: 1, status: 1, emailVerified: 1 });
organizationMembershipSchema.index({ organization: 1, status: 1, requestedAt: -1 });

export default mongoose.model("OrganizationMembership", organizationMembershipSchema);
