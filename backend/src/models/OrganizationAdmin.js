import mongoose from "mongoose";

const organizationAdminSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    type: { type: String, enum: ["main", "sub"], required: true },
    status: { type: String, enum: ["active", "pending", "suspended", "revoked"], default: "pending", required: true },
    permissions: { type: [String], default: [] },
    baseRole: { type: String, enum: ["user", "passenger", "driver"] },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

organizationAdminSchema.index({ user: 1, organization: 1 }, { unique: true });
organizationAdminSchema.index({ organization: 1, status: 1 });

export default mongoose.model("OrganizationAdmin", organizationAdminSchema);
