import mongoose from "mongoose";

const organizationActivationTokenSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    intendedEmail: { type: String, required: true, lowercase: true, trim: true },
    intendedName: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    designation: { type: String, trim: true, maxlength: 120 },
    codeHash: { type: String, required: true, select: false },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
    usedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    invalidatedAt: { type: Date },
  },
  { timestamps: true }
);

organizationActivationTokenSchema.index({ intendedEmail: 1, usedAt: 1 });
organizationActivationTokenSchema.index({ organization: 1, expiresAt: 1 });

export default mongoose.model("OrganizationActivationToken", organizationActivationTokenSchema);
