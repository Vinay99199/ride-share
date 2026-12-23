import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    emailOtp: {
      type: String,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    emailOtpExpiresAt: {
      type: Date,
    },
    emailOtpHash: {
      type: String,
      select: false,
    },
    emailOtpAttempts: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    emailOtpLockedUntil: {
      type: Date,
      select: false,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
    },
    profileImageUrl: {
      type: String,
      trim: true,
      maxlength: 2048,
    },
    profileImagePublicId: {
      type: String,
      trim: true,
      maxlength: 255,
      select: false,
    },
    profileImageHash: {
      type: String,
      trim: true,
      match: /^[a-f0-9]{64}$/,
      select: false,
    },

    password: {
      type: String,
      required: true,
    },
    authVersion: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
      validate: Number.isInteger,
    },
    mfaEnabled: {
      type: Boolean,
      default: false,
    },
    mfaSecretEncrypted: {
      type: String,
      select: false,
    },
    mfaPendingSecretEncrypted: {
      type: String,
      select: false,
    },
    mfaRecoveryCodeHashes: {
      type: [String],
      default: undefined,
      select: false,
    },
    mfaLastUsedStep: {
      type: Number,
      default: -1,
      select: false,
    },
    pendingEmail: {
      type: String,
      lowercase: true,
      trim: true,
      select: false,
    },
    pendingEmailOtpHash: {
      type: String,
      select: false,
    },
    pendingEmailOtpExpiresAt: {
      type: Date,
      select: false,
    },

    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
    },
    organizationEmailVerified: {
      type: Boolean,
      default: false,
    },
    organizationMembershipStatus: {
      type: String,
      enum: ["pending", "active", "rejected", "suspended", "unlinked"],
      default: "unlinked",
    },

    homeLocation: {
      type: {
        type: String,
        enum: ["Point"],
       // required: true,
      },
      coordinates: {
        type: [Number],
        //required: true,
      },
    },
    homeLocationName: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    homeAddress: {
      type: String,
      trim: true,
      maxlength: 500,
    },

    verificationStatus: {
      type: String,
      enum: ["not_submitted", "pending", "verified", "rejected"],
      default: "not_submitted",
    },

    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    ratingCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Rating count must be a non-negative integer",
      },
    },

    role: {
      type: String,
      enum: [
        "user",
        "passenger",
        "driver",
        "organization",
        "organizationAdmin",
        "organizationSubAdmin",
        "superAdmin",
      ],
      default: "user",
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },

    identityVerification: {
      type: new mongoose.Schema(
        {
          legalName: { type: String, trim: true, maxlength: 120 },
          documentType: {
            type: String,
            enum: ["passport", "national_id", "driver_license"],
          },
          documentLast4: {
            type: String,
            match: /^[A-Za-z0-9]{4}$/,
          },
          submittedAt: { type: Date },
          rejectionReason: { type: String, trim: true, maxlength: 500 },
          reviewedAt: { type: Date },
          reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
          },
          verificationMethod: {
            type: String,
            enum: ["reviewer", "platform_owner_self_attestation"],
          },
          ownerAttestedAt: { type: Date },
          ownerAttestedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
          },
          ownerAttestationPolicyVersion: { type: String, trim: true, maxlength: 40 },
        },
        { _id: false }
      ),
      select: false,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ homeLocation: "2dsphere" });
userSchema.index({ organization: 1 });

const User = mongoose.model("User", userSchema);

export default User;