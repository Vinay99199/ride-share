import mongoose from "mongoose";

const organizationPasswordSetupTokenSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    intendedEmail: { type: String, required: true, lowercase: true, trim: true },
    tokenHash: { type: String, required: true, select: false },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
    invalidatedAt: { type: Date },
  },
  { timestamps: true }
);

organizationPasswordSetupTokenSchema.index({ tokenHash: 1 }, { unique: true });
organizationPasswordSetupTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model(
  "OrganizationPasswordSetupToken",
  organizationPasswordSetupTokenSchema
);
