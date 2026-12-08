import mongoose from "mongoose";

const organizationDomainSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    domain: { type: String, required: true, lowercase: true, trim: true },
    isActive: { type: Boolean, default: false, required: true },
    verificationStatus: {
      type: String,
      enum: ["pending", "verified", "rejected"],
      default: "pending",
      required: true,
    },
    verificationMethod: {
      type: String,
      enum: ["dns_txt", "manual_superadmin", "existing_organization"],
      default: "manual_superadmin",
    },
    verificationTokenHash: { type: String, select: false },
    dnsRecordName: { type: String, trim: true, lowercase: true },
    dnsVerificationTokenExpiresAt: { type: Date },
    verifiedAt: { type: Date },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

organizationDomainSchema.index({ domain: 1 }, { unique: true });
organizationDomainSchema.index({ organization: 1, isActive: 1 });

export default mongoose.model("OrganizationDomain", organizationDomainSchema);
