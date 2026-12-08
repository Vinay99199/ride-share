import mongoose from "mongoose";

const reportSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
    },
    ride: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ride",
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },

    type: {
      type: String,
      enum: ["safety", "behavior", "payment", "other"],
      required: true,
    },

    description: {
      type: String,
      required: true,
      trim: true,
    },

    status: {
      type: String,
      enum: ["pending", "open", "under_review", "reviewed", "resolved", "rejected"],
      default: "pending",
    },
    category: {
      type: String,
      enum: ["safety", "behavior", "payment", "other"],
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    internalNotes: {
      type: [
        new mongoose.Schema(
          {
            note: { type: String, required: true, trim: true, maxlength: 2000 },
            actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
            at: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
      select: false,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    reviewedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

reportSchema.index({ organization: 1, status: 1, createdAt: -1 });
reportSchema.index({ ride: 1, status: 1 });

const Report = mongoose.model("Report", reportSchema);

export default Report;