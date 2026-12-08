import mongoose from "mongoose";

const organizationApplicationSchema = new mongoose.Schema(
  {
    referenceId: { type: String, required: true, unique: true, uppercase: true, trim: true },
    status: {
      type: String,
      enum: ["pending", "under_review", "additional_information_required", "approved", "rejected", "suspended"],
      default: "pending",
      required: true,
    },
    organizationName: { type: String, required: true, trim: true, maxlength: 120 },
    organizationType: { type: String, required: true, trim: true, maxlength: 80 },
    website: { type: String, trim: true, maxlength: 2048 },
    logoUrl: { type: String, trim: true, maxlength: 2048 },
    verificationDocuments: {
      type: [String],
      default: [],
      validate: {
        validator: (documents) =>
          documents.every((document) => typeof document === "string" && document.length <= 2048),
        message: "Verification document references must be valid strings",
      },
    },
    officialDomain: { type: String, lowercase: true, trim: true },
    contactEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    contactPhone: { type: String, required: true, trim: true, maxlength: 30 },
    country: { type: String, required: true, trim: true, maxlength: 100 },
    state: { type: String, required: true, trim: true, maxlength: 100 },
    city: { type: String, required: true, trim: true, maxlength: 100 },
    address: { type: String, required: true, trim: true, maxlength: 500 },
    description: { type: String, trim: true, maxlength: 1000 },
    representativeName: { type: String, required: true, trim: true, maxlength: 120 },
    designation: { type: String, required: true, trim: true, maxlength: 120 },
    representativeEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    representativePhone: { type: String, required: true, trim: true, maxlength: 30 },
    approximateMembers: { type: Number, min: 1, max: 100000000 },
    reasonForJoining: { type: String, required: true, trim: true, maxlength: 2000 },
    additionalInformation: { type: String, trim: true, maxlength: 2000 },
    organizationPasswordHash: { type: String, select: false },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: "Organization" },
    approvalEmailStatus: {
      type: String,
      enum: ["not_sent", "pending", "sending", "sent", "failed"],
      default: "not_sent",
      required: true,
    },
    approvalEmailAttempts: { type: Number, default: 0, min: 0 },
    approvalEmailLastAttemptAt: { type: Date },
    approvalEmailSentAt: { type: Date },
    approvalEmailErrorCode: {
      type: String,
      enum: ["SMTP_NOT_READY", "ORGANIZATION_CODE_UNAVAILABLE", "DELIVERY_FAILED"],
    },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    rejectionReason: { type: String, trim: true, maxlength: 1000 },
    statusHistory: {
      type: [
        new mongoose.Schema(
          {
            status: { type: String, required: true },
            note: { type: String, trim: true, maxlength: 1000 },
            actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
            at: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

organizationApplicationSchema.index({ organizationName: 1 });
organizationApplicationSchema.index({ officialDomain: 1 });
organizationApplicationSchema.index({ status: 1, createdAt: -1 });
organizationApplicationSchema.index({ status: 1, approvalEmailStatus: 1, createdAt: -1 });

export default mongoose.model("OrganizationApplication", organizationApplicationSchema);
