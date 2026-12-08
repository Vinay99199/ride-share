import mongoose from "mongoose";

const subAdminInvitationSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    invitedUser: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    invitedEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    invitedName: { type: String, trim: true, maxlength: 120 },
    permissions: { type: [String], default: [] },
    tokenHash: { type: String, required: true, select: false },
    status: { type: String, enum: ["pending", "accepted", "rejected", "expired", "revoked"], default: "pending", required: true },
    expiresAt: { type: Date, required: true },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    acceptedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    acceptedAt: { type: Date },
  },
  { timestamps: true }
);

subAdminInvitationSchema.index({ organization: 1, invitedEmail: 1, status: 1 });
subAdminInvitationSchema.index({ expiresAt: 1 });

export default mongoose.model("SubAdminInvitation", subAdminInvitationSchema);
