import mongoose from "mongoose";

const platformBootstrapSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    claimId: { type: String, required: true, select: false },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "platform_bootstrap" }
);

export default mongoose.model("PlatformBootstrap", platformBootstrapSchema);
