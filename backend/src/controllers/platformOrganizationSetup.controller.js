import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import Organization from "../models/Organization.js";
import OrganizationApplication from "../models/OrganizationApplication.js";
import OrganizationMembership from "../models/OrganizationMembership.js";
import OrganizationAdmin from "../models/OrganizationAdmin.js";
import OrganizationSetupTransaction from "../models/OrganizationSetupTransaction.js";
import OrganizationLoginOtp from "../models/OrganizationLoginOtp.js";
import PlatformBootstrap from "../models/PlatformBootstrap.js";
import AdminAuditLog from "../models/AdminAuditLog.js";
import User from "../models/User.js";
import { sendOrganizationEmail } from "../utils/email.js";
import {
  generateOrganizationMembershipCode,
  hashOrganizationCode,
  hashOrganizationMembershipCode,
} from "../services/organizationCode.service.js";
import generateToken from "../utils/generateToken.js";
import sessionService, {
  durationToMs,
  setRefreshTokenCookie,
} from "../services/session.service.js";
import notificationService from "../services/notification.service.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const domainPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const phonePattern = /^[+0-9().\-\s]+$/;
const organizationTypes = new Set([
  "company", "college", "university", "institute", "school", "institution",
  "it_company", "startup", "government", "private_institution",
  "educational_institution", "other",
]);
const setupFields = new Set([
  "organizationName", "organizationType", "officialEmail", "officialDomain",
  "website", "country", "state", "city", "address", "description",
  "adminName", "adminPhone", "representativeEmail",
]);

const hashSecret = (value, secret) => {
  if (!secret) throw new Error("JWT_SECRET is required for organization access credentials");
  return createHmac("sha256", secret).update(value).digest("hex");
};

const otpHash = (setupId, email, otp, secret) =>
  hashSecret(`${setupId}:${email}:${otp}`, secret);

const loginOtpHash = (challengeId, email, otp, secret) =>
  hashSecret(`organization-login:${challengeId}:${email}:${otp}`, secret);

const equalHash = (actual, expected) => {
  if (typeof actual !== "string" || typeof expected !== "string") return false;
  const left = Buffer.from(actual, "hex");
  const right = Buffer.from(expected, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
};

const generatedOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
const generatedOrganizationCode = () => randomBytes(32).toString("base64url");
const generatedLoginOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
const maskEmail = (email) => {
  const [name = "", domain = ""] = email.split("@");
  return `${name.slice(0, 1)}***@${domain}`;
};

const organizationCodeDeliveryUrl = (env = process.env) => {
  const url = new URL(env.FRONTEND_URL || "http://localhost:5173");
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new TypeError("FRONTEND_URL must use HTTP or HTTPS");
  }
  url.pathname = "/organization-access";
  url.search = "";
  url.hash = "";
  return url.toString();
};

export const createPlatformOrganizationSetupController = ({
  mongoose: mongooseInstance = mongoose,
  SetupModel = OrganizationSetupTransaction,
  OrganizationModel = Organization,
  ApplicationModel = OrganizationApplication,
  MembershipModel = OrganizationMembership,
  OrganizationAdminModel = OrganizationAdmin,
  BootstrapModel = PlatformBootstrap,
  AuditModel = AdminAuditLog,
  LoginOtpModel = OrganizationLoginOtp,
  UserModel = User,
  emailSender = sendOrganizationEmail,
  bcryptLibrary = bcrypt,
  tokenGenerator = generateToken,
  sessions = sessionService,
  setRefreshCookie = setRefreshTokenCookie,
  secret = () => process.env.ORGANIZATION_CODE_HASH_SECRET || process.env.JWT_SECRET,
  otpGenerator = generatedOtp,
  loginOtpGenerator = generatedLoginOtp,
  codeGenerator = generatedOrganizationCode,
  membershipCodeGenerator = generateOrganizationMembershipCode,
  membershipCodeHasher = hashOrganizationMembershipCode,
  now = () => new Date(),
  logger = console,
  notifications = { notifyAfterCommit: async () => {} },
} = {}) => {
  const authorizeOwner = async (req) => {
    if (req.user?.role !== "superAdmin") return false;
    const bootstrap = await BootstrapModel.findById("super-admin")
      .select("owner")
      .lean();
    return Boolean(
      bootstrap?.owner &&
      String(bootstrap.owner) === String(req.user._id)
    );
  };

  const deliverOtp = async (setup, otp) => {
    await emailSender({
      to: setup.officialEmail,
      subject: "Organization email verification code",
      heading: "Verify the organization login email",
      message: `Your AVONEX organization verification code is ${otp}. It expires in 10 minutes. Enter it only in Platform Control. Do not share it with the organization representative.`,
    });
  };

  const createSetup = async (req, res) => {
    if (!await authorizeOwner(req)) {
      return res.status(403).json({ success: false, message: "Platform Owner access required" });
    }
    const body = req.body;
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((field) => !setupFields.has(field))
    ) {
      return res.status(400).json({ success: false, message: "A valid organization setup is required" });
    }

    const organizationName = typeof body.organizationName === "string" ? body.organizationName.trim() : "";
    const organizationType = body.organizationType;
    const officialEmail = typeof body.officialEmail === "string" ? body.officialEmail.trim().toLowerCase() : "";
    const officialDomain = typeof body.officialDomain === "string"
      ? body.officialDomain.trim().toLowerCase().replace(/^www\./, "")
      : "";
    const adminName = typeof body.adminName === "string" ? body.adminName.trim() : "";
    const adminPhone = typeof body.adminPhone === "string" ? body.adminPhone.trim() : "";
    const representativeEmail = typeof body.representativeEmail === "string"
      ? body.representativeEmail.trim().toLowerCase()
      : "";

    if (
      organizationName.length < 2 ||
      organizationName.length > 120 ||
      !organizationTypes.has(organizationType) ||
      !emailPattern.test(officialEmail) ||
      officialEmail.length > 254 ||
      (officialDomain && !domainPattern.test(officialDomain)) ||
      adminName.length < 2 ||
      adminName.length > 120 ||
      adminPhone.length < 3 ||
      adminPhone.length > 30 ||
      !phonePattern.test(adminPhone) ||
      (representativeEmail && (!emailPattern.test(representativeEmail) || representativeEmail.length > 254))
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide valid organization, official email, and main administrator details",
      });
    }
    if (body.website && !/^https?:\/\/[^\s]+$/i.test(body.website)) {
      return res.status(400).json({ success: false, message: "Website must use HTTP or HTTPS" });
    }
    for (const field of ["country", "state", "city", "address"]) {
      if (typeof body[field] !== "string" || !body[field].trim()) {
        return res.status(400).json({ success: false, message: `${field} is required` });
      }
    }

    try {
      const [existingOrganization, existingUser, oldApplication] = await Promise.all([
        OrganizationModel.findOne({
          $or: [
            { name: { $regex: `^${organizationName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } },
            { officialEmail },
          ],
        }).lean(),
        UserModel.findOne({ email: officialEmail }).lean(),
        ApplicationModel.findOne({
          organizationName: { $regex: `^${organizationName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
          status: { $nin: ["rejected"] },
        }).lean(),
      ]);
      const pendingSetup = await SetupModel.findOne({
        operation: "create",
        status: "otp_pending",
        otpExpiresAt: { $gt: now() },
        officialEmail,
      }).lean();
      if (existingOrganization || oldApplication) {
        return res.status(409).json({
          success: false,
          code: "ORGANIZATION_CONFLICT",
          message: "An organization or application already uses this name",
        });
      }
      if (existingUser) {
        return res.status(409).json({
          success: false,
          code: "ORGANIZATION_EMAIL_ACCOUNT_EXISTS",
          message: "The official email is already linked to an AVONEX account; resolve that account before setup",
        });
      }
      if (pendingSetup) {
        return res.status(409).json({
          success: false,
          code: "ORGANIZATION_SETUP_ALREADY_PENDING",
          message: "A verification for this official email is already pending. Resume it or wait for its code to expire before starting another setup.",
        });
      }

      const otp = otpGenerator();
      if (!/^\d{6}$/.test(String(otp))) {
        throw new Error("Organization OTP generator returned an invalid code");
      }
      const sentAt = now();
      const setupId = new mongooseInstance.Types.ObjectId();
      const setup = await SetupModel.create({
        _id: setupId,
        owner: req.user._id,
        operation: "create",
        status: "otp_pending",
        organizationName,
        organizationType,
        officialEmail,
        ...(officialDomain ? { officialDomain } : {}),
        website: body.website?.trim() || undefined,
        country: body.country.trim(),
        state: body.state.trim(),
        city: body.city.trim(),
        address: body.address.trim(),
        description: typeof body.description === "string" ? body.description.trim() : undefined,
        adminName,
        adminPhone,
        representativeEmail: representativeEmail || undefined,
        otpHash: otpHash(String(setupId), officialEmail, String(otp), secret()),
        otpAttempts: 0,
        otpExpiresAt: new Date(sentAt.getTime() + 10 * 60 * 1000),
        otpSentAt: sentAt,
      });

      try {
        await deliverOtp(setup, String(otp));
      } catch (error) {
        logger.error(
          "Organization setup OTP delivery failed:",
          error instanceof Error ? error.name : "UnknownError"
        );
        return res.status(502).json({
          success: false,
          retryable: true,
          setupId: setup._id,
          message: "Setup is saved, but the verification email could not be delivered. Retry the OTP from Platform Control.",
        });
      }
      return res.status(201).json({
        success: true,
        setupId: setup._id,
        recipient: maskEmail(officialEmail),
        message: "A verification code was sent to the official organization email",
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ success: false, message: "An organization setup with these details already exists" });
      }
      logger.error(
        "Organization setup creation failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return res.status(500).json({ success: false, message: "Unable to start organization setup" });
    }
  };

  const createReissue = async (req, res) => {
    if (!await authorizeOwner(req)) {
      return res.status(403).json({ success: false, message: "Platform Owner access required" });
    }
    const { organizationId } = req.params;
    if (!mongooseInstance.isValidObjectId(organizationId)) {
      return res.status(400).json({ success: false, message: "Invalid organization ID" });
    }
    try {
      const organization = await OrganizationModel.findById(organizationId)
        .select("name officialEmail adminId isActive approvalStatus")
        .lean();
      if (!organization || !organization.officialEmail) {
        return res.status(404).json({ success: false, message: "Organization or verified login email not found" });
      }
      if (organization.isActive === false || organization.approvalStatus !== "approved") {
        return res.status(403).json({ success: false, message: "Only active approved organizations can receive a new access code" });
      }
      const otp = String(otpGenerator());
      if (!/^\d{6}$/.test(otp)) throw new Error("Organization OTP generator returned an invalid code");
      const sentAt = now();
      const setupId = new mongooseInstance.Types.ObjectId();
      const setup = await SetupModel.create({
        _id: setupId,
        owner: req.user._id,
        operation: "reissue",
        organization: organization._id,
        officialEmail: organization.officialEmail,
        status: "otp_pending",
        otpHash: otpHash(String(setupId), organization.officialEmail, otp, secret()),
        otpAttempts: 0,
        otpExpiresAt: new Date(sentAt.getTime() + 10 * 60 * 1000),
        otpSentAt: sentAt,
      });
      try {
        await deliverOtp(setup, otp);
      } catch (error) {
        logger.error(
          "Organization code reissue OTP delivery failed:",
          error instanceof Error ? error.name : "UnknownError"
        );
        return res.status(502).json({
          success: false,
          retryable: true,
          setupId: setup._id,
          message: "The existing code remains unchanged, but the verification email could not be delivered. Retry from Platform Control.",
        });
      }
      return res.status(201).json({
        success: true,
        setupId: setup._id,
        recipient: maskEmail(organization.officialEmail),
        message: "A verification code was sent to the existing official organization email",
      });
    } catch (error) {
      logger.error(
        "Organization code reissue request failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return res.status(500).json({ success: false, message: "Unable to start organization code reissue" });
    }
  };

  const resendOtp = async (req, res) => {
    if (!await authorizeOwner(req)) {
      return res.status(403).json({ success: false, message: "Platform Owner access required" });
    }
    if (!mongooseInstance.isValidObjectId(req.params.setupId)) {
      return res.status(400).json({ success: false, message: "Invalid setup ID" });
    }
    const setup = await SetupModel.findOne({
      _id: req.params.setupId,
      owner: req.user._id,
      status: { $in: ["otp_pending", "delivery_pending"] },
    }).select("+otpHash");
    if (!setup) return res.status(404).json({ success: false, message: "Pending organization setup not found" });
    if (
      setup.otpSentAt &&
      now().getTime() - new Date(setup.otpSentAt).getTime() < 60_000
    ) {
      return res.status(429).json({ success: false, message: "Wait one minute before requesting another verification code" });
    }
    if (setup.operation === "create" && setup.status === "delivery_pending") {
      try {
        const organization = await OrganizationModel.findById(setup.organization)
          .select("name adminId officialEmail isActive approvalStatus")
          .lean();
        if (
          !organization ||
          organization.officialEmail !== setup.officialEmail ||
          organization.isActive === false ||
          organization.approvalStatus !== "approved"
        ) {
          return res.status(409).json({
            success: false,
            message: "This organization is not eligible for access-code email delivery",
          });
        }
        const code = codeGenerator();
        if (typeof code !== "string" || code.length < 32 || code.length > 128) {
          throw new Error("Organization code generator returned an invalid value");
        }
        const pendingCodeHash = hashOrganizationCode(code, secret());
        const session = await mongooseInstance.startSession();
        try {
          await session.withTransaction(async () => {
            const updated = await OrganizationModel.findOneAndUpdate(
              {
                _id: organization._id,
                isActive: { $ne: false },
                approvalStatus: "approved",
              },
              { $set: { pendingOrganizationCodeHash: pendingCodeHash } },
              { returnDocument: "after", session }
            );
            if (!updated) {
              throw Object.assign(new Error("Organization changed during access email retry"), {
                statusCode: 409,
              });
            }
          });
        } finally {
          await session.endSession();
        }
        await emailSender({
          to: setup.officialEmail,
          subject: "Your AVONEX Organization Code",
          heading: "Organization sign-in is ready",
          message: `Your AVONEX Organization Code is ${code}. Keep it private. Sign in using the code and the verified official email address to receive a secure, single-use login OTP.`,
          actionText: "Open organization sign in",
          actionUrl: organizationCodeDeliveryUrl(),
        });

        const finalSession = await mongooseInstance.startSession();
        try {
          await finalSession.withTransaction(async () => {
            const promoted = await OrganizationModel.findOneAndUpdate(
              { _id: organization._id, pendingOrganizationCodeHash: pendingCodeHash },
              {
                $set: {
                  organizationCodeHash: pendingCodeHash,
                  organizationCodeAccessEnabled: true,
                  officialEmailVerifiedAt: now(),
                },
                $unset: {
                  pendingOrganizationCodeHash: "",
                  organizationCode: "",
                  legacyOrganizationCodeHash: "",
                },
              },
              { returnDocument: "after", session: finalSession }
            );
            if (!promoted) {
              throw Object.assign(new Error("Organization code promotion failed"), {
                statusCode: 409,
              });
            }
            await SetupModel.updateOne(
              { _id: setup._id, owner: req.user._id, status: "delivery_pending" },
              { $set: { status: "completed" } },
              { session: finalSession }
            );
          });
        } finally {
          await finalSession.endSession();
        }
        return res.status(200).json({
          success: true,
          recipient: maskEmail(setup.officialEmail),
          message: "A new Organization Code was sent to the verified email",
        });
      } catch (error) {
        if (error.statusCode) {
          return res.status(error.statusCode).json({ success: false, message: error.message });
        }
        logger.error(
          "Organization access email retry failed:",
          error instanceof Error ? error.name : "UnknownError"
        );
        return res.status(502).json({
          success: false,
          retryable: true,
          message: "The secure access email could not be delivered. Try again later.",
        });
      }
    }
    const otp = String(otpGenerator());
    if (!/^\d{6}$/.test(otp)) throw new Error("Organization OTP generator returned an invalid code");
    const sentAt = now();
    setup.status = "otp_pending";
    setup.otpHash = otpHash(String(setup._id), setup.officialEmail, otp, secret());
    setup.otpAttempts = 0;
    setup.otpExpiresAt = new Date(sentAt.getTime() + 10 * 60 * 1000);
    setup.otpSentAt = sentAt;
    await setup.save();
    try {
      await deliverOtp(setup, otp);
      return res.status(200).json({
        success: true,
        recipient: maskEmail(setup.officialEmail),
        message: "A new verification code was sent",
      });
    } catch (error) {
      logger.error(
        "Organization verification OTP resend failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return res.status(502).json({
        success: false,
        retryable: true,
        message: "The verification email could not be delivered. Try again later.",
      });
    }
  };

  const verifyEmail = async (req, res) => {
    if (!await authorizeOwner(req)) {
      return res.status(403).json({ success: false, message: "Platform Owner access required" });
    }
    const { setupId } = req.params;
    const { otp } = req.body || {};
    if (!mongooseInstance.isValidObjectId(setupId)) {
      return res.status(400).json({ success: false, message: "Invalid setup ID" });
    }
    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ success: false, message: "Enter the 6-digit email verification code" });
    }

    let setup;
    try {
      setup = await SetupModel.findOne({
        _id: setupId,
        owner: req.user._id,
      }).select("+otpHash +otpAttempts").lean();
    } catch (error) {
      logger.error("Organization setup lookup failed:", error instanceof Error ? error.name : "UnknownError");
      return res.status(500).json({ success: false, message: "Unable to verify organization email" });
    }
    if (!setup || setup.status !== "otp_pending") {
      return res.status(404).json({ success: false, message: "Pending organization email verification not found" });
    }
    if (!setup.otpExpiresAt || new Date(setup.otpExpiresAt) <= now()) {
      return res.status(410).json({ success: false, message: "The verification code expired. Request a new code." });
    }
    if ((setup.otpAttempts || 0) >= 5) {
      return res.status(429).json({ success: false, message: "Verification attempts exceeded. Request a new code." });
    }
    if (!equalHash(setup.otpHash, otpHash(String(setup._id), setup.officialEmail, otp, secret()))) {
      await SetupModel.updateOne(
        { _id: setup._id, owner: req.user._id, status: "otp_pending", otpAttempts: { $lt: 5 } },
        { $inc: { otpAttempts: 1 } }
      );
      return res.status(400).json({ success: false, message: "Invalid verification code" });
    }

    const code = codeGenerator();
    if (typeof code !== "string" || code.length < 32 || code.length > 128) {
      throw new Error("Organization code generator returned an invalid code");
    }
    const pendingCodeHash = hashOrganizationCode(code, secret());
    const session = await mongooseInstance.startSession();
    let organization;
    let membershipCode;
    try {
      await session.withTransaction(async () => {
        const claimed = await SetupModel.findOneAndUpdate(
          {
            _id: setup._id,
            owner: req.user._id,
            status: "otp_pending",
            otpHash: setup.otpHash,
            otpExpiresAt: { $gt: now() },
            otpAttempts: { $lt: 5 },
          },
          {
            $set: { status: "processing", verifiedAt: now() },
            $unset: { otpHash: "", otpExpiresAt: "" },
          },
          { returnDocument: "after", session }
        );
        if (!claimed) {
          throw Object.assign(new Error("Organization verification changed; request a new code"), { statusCode: 409 });
        }

        const existingOrgId = claimed.organization;
        if (claimed.operation === "create" && !existingOrgId) {
          const duplicateUser = await UserModel.findOne({
            email: claimed.officialEmail,
          }).session(session);
          if (duplicateUser) {
            throw Object.assign(new Error("The verified organization email is already linked to an AVONEX account"), { statusCode: 409 });
          }
          membershipCode = membershipCodeGenerator();
          const [createdOrganization] = await OrganizationModel.create([{
            name: claimed.organizationName,
            type: claimed.organizationType,
            description: claimed.description,
            country: claimed.country,
            state: claimed.state,
            city: claimed.city,
            address: claimed.address,
            website: claimed.website,
            officialEmail: claimed.officialEmail,
            officialEmailVerifiedAt: claimed.verifiedAt,
            supportEmail: claimed.officialEmail,
            contactPerson: claimed.adminName,
            contactPhone: claimed.adminPhone,
            pendingOrganizationCodeHash: pendingCodeHash,
            membershipCodeHash: membershipCodeHasher(membershipCode),
            organizationCodeAccessEnabled: false,
            allowedDomains: [],
            verifiedDomains: [],
            domainVerificationStatus: "pending",
            approvalStatus: "approved",
            isActive: true,
          }], { session });
          const randomPassword = randomBytes(64).toString("base64url");
          const [mainAdmin] = await UserModel.create([{
            name: claimed.adminName,
            email: claimed.officialEmail,
            phone: claimed.adminPhone,
            password: await bcryptLibrary.hash(randomPassword, 12),
            role: "organizationAdmin",
            organization: createdOrganization._id,
            verificationStatus: "not_submitted",
            isEmailVerified: true,
            organizationEmailVerified: false,
            organizationMembershipStatus: "active",
            isActive: true,
          }], { session });
          createdOrganization.adminId = mainAdmin._id;
          await createdOrganization.save({ session });
          await MembershipModel.findOneAndUpdate(
            { user: mainAdmin._id, organization: createdOrganization._id },
            {
              $set: {
                organizationEmail: claimed.officialEmail,
                status: "active",
                emailVerified: false,
                verificationSource: "admin",
              },
            },
            { upsert: true, setDefaultsOnInsert: true, session }
          );
          await OrganizationAdminModel.findOneAndUpdate(
            { user: mainAdmin._id, organization: createdOrganization._id },
            { $set: { type: "main", status: "active", permissions: [], assignedBy: req.user._id } },
            { upsert: true, setDefaultsOnInsert: true, runValidators: true, session }
          );
          await SetupModel.updateOne(
            { _id: claimed._id },
            { $set: { status: "delivery_pending", organization: createdOrganization._id } },
            { session }
          );
          await AuditModel.create([{
            admin: req.user._id,
            organization: createdOrganization._id,
            action: "organization.onboarding.complete",
            entityType: "organization",
            entityId: createdOrganization._id,
            previousStatus: "email_unverified",
            newStatus: "approved",
            decisionAt: claimed.verifiedAt,
            reason: "Organization login email verified by one-time email code",
            fieldsChanged: ["organization", "mainAdmin", "officialEmailVerified"],
          }], { session });
          await AuditModel.create([{
            admin: req.user._id,
            organization: createdOrganization._id,
            action: "organization.membership_code.rotate",
            entityType: "organizationMembershipCode",
            entityId: createdOrganization._id,
            previousStatus: null,
            newStatus: "active",
            decisionAt: claimed.verifiedAt,
            reason: "Initial membership code generated during organization setup",
            fieldsChanged: ["membershipCodeHash"],
          }], { session });
          organization = createdOrganization;
          return;
        }

        const existingOrganization = await OrganizationModel.findById(existingOrgId)
          .session(session);
        if (
          !existingOrganization ||
          existingOrganization.officialEmail !== claimed.officialEmail ||
          existingOrganization.isActive === false ||
          existingOrganization.approvalStatus !== "approved"
        ) {
          throw Object.assign(new Error("Organization is no longer eligible for code reissue"), { statusCode: 409 });
        }
        organization = await OrganizationModel.findOneAndUpdate(
          {
            _id: existingOrgId,
            officialEmail: claimed.officialEmail,
            isActive: { $ne: false },
            approvalStatus: "approved",
          },
          {
            $set: {
              pendingOrganizationCodeHash: pendingCodeHash,
              officialEmailVerifiedAt: claimed.verifiedAt,
            },
          },
          { returnDocument: "after", session }
        );
        if (!organization) {
          throw Object.assign(new Error("Organization is no longer eligible for code reissue"), { statusCode: 409 });
        }
        await SetupModel.updateOne(
          { _id: claimed._id },
          { $set: { status: "delivery_pending" } },
          { session }
        );
      });
    } catch (error) {
      if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
      if (error.code === 11000) {
        return res.status(409).json({
          success: false,
          message: "Organization setup conflicts with an existing user, organization, domain, or access code",
        });
      }
      logger.error(
        "Verified organization setup failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return res.status(500).json({ success: false, message: "Unable to complete organization setup" });
    } finally {
      await session.endSession();
    }

    const loginUrl = organizationCodeDeliveryUrl();
    try {
      await emailSender({
        to: setup.officialEmail,
        subject: "Your AVONEX Organization Code",
        heading: setup.operation === "create"
          ? "Organization sign-in is ready"
          : "Organization access code reissued",
        message: `Your AVONEX Organization Code is ${code}. Keep it private. Sign in using the code and the verified official email address to receive a secure, single-use login OTP.${membershipCode ? ` Your Organization Membership Code is ${membershipCode}. Share it only with people you authorize to request membership; organization membership still requires administrator approval.` : ""}`,
        actionText: "Open organization sign in",
        actionUrl: loginUrl,
      });
    } catch (error) {
      logger.error(
        "Organization Code delivery failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return res.status(502).json({
        success: false,
        organizationCreated: true,
        retryable: true,
        setupId: setup._id,
        organization: { id: String(organization._id), name: organization.name },
        message: "The organization is ready, but its access email failed. Retry the secure access email from Platform Control.",
      });
    }

    const finalSession = await mongooseInstance.startSession();
    try {
      await finalSession.withTransaction(async () => {
        const promoted = await OrganizationModel.findOneAndUpdate(
          { _id: organization._id, pendingOrganizationCodeHash: pendingCodeHash },
          {
            $set: {
              organizationCodeHash: pendingCodeHash,
              organizationCodeAccessEnabled: true,
              officialEmailVerifiedAt: now(),
            },
            $unset: {
              pendingOrganizationCodeHash: "",
              organizationCode: "",
              legacyOrganizationCodeHash: "",
            },
          },
          { returnDocument: "after", session: finalSession }
        );
        if (!promoted) {
          throw Object.assign(new Error("Organization code promotion failed"), { statusCode: 409 });
        }
        await SetupModel.updateOne(
          { _id: setup._id, owner: req.user._id, status: "delivery_pending" },
          { $set: { status: "completed" } },
          { session: finalSession }
        );
        await AuditModel.create([{
          admin: req.user._id,
          organization: organization._id,
          action: "organization.code.issue",
          entityType: "organization",
          entityId: organization._id,
          previousStatus: "code_pending_delivery",
          newStatus: "code_delivered",
          decisionAt: now(),
          fieldsChanged: ["organizationCodeHash", "organizationCodeAccessEnabled"],
        }], { session: finalSession });
      });
    } catch (error) {
      if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
      logger.error(
        "Organization access-code activation failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return res.status(500).json({
        success: false,
        retryable: true,
        message: "The access email was accepted, but activation did not complete. Retry the secure access email from Platform Control.",
      });
    } finally {
      await finalSession.endSession();
    }

    await notifications.notifyAfterCommit([{
      recipient: organization.adminId,
      type: "organization_access_ready",
      title: setup.operation === "create"
        ? "Organization sign-in ready"
        : "Organization access code reissued",
      message: "The organization access code was sent to the verified official email address.",
      eventKey: `organization-setup:${setup._id}:access-ready`,
    }]);

    return res.status(200).json({
      success: true,
      message: setup.operation === "create"
        ? "Organization setup completed and the Organization Code was sent to the verified email"
        : "Organization code reissue completed and the updated code was sent to the verified email",
      organization: { id: String(organization._id), name: organization.name },
    });
  };

  const logAuthenticationEvent = (level, event, details) => {
    if (typeof logger?.[level] === "function") {
      logger[level](event, ...(details ? [details] : []));
    }
  };
  const logRejectedOrganizationChallenge = (reasonCode) => {
    logAuthenticationEvent("warn", "organization.auth.challenge_rejected", { reasonCode });
  };
  const findOrganizationLookupRejectionReason = async ({ email, codeValues, codeHashes }) => {
    const candidates = await OrganizationModel.find({ officialEmail: email })
      .select("isActive approvalStatus officialEmailVerifiedAt organizationCode")
      .select("+organizationCodeHash +legacyOrganizationCodeHash")
      .lean();
    if (!candidates.length) return "organization_not_found";

    const activeCandidates = candidates.filter(({ isActive }) => isActive !== false);
    if (!activeCandidates.length) return "organization_inactive";
    const verifiedCandidates = activeCandidates.filter(
      ({ officialEmailVerifiedAt }) => officialEmailVerifiedAt instanceof Date
    );
    if (!verifiedCandidates.length) {
      return "email_verification_missing";
    }
    const approvedCandidates = verifiedCandidates.filter(
      ({ approvalStatus }) => approvalStatus === "approved"
    );
    if (!approvedCandidates.length) return "organization_not_found";

    const codeMatches = approvedCandidates.some((candidate) => {
      const rawCodeMatches = typeof candidate.organizationCode === "string" &&
        codeValues.some(
          (value) => candidate.organizationCode.toUpperCase() === value.toUpperCase()
        );
      const hashedCodeMatches = codeHashes.includes(candidate.organizationCodeHash) ||
        codeHashes.includes(candidate.legacyOrganizationCodeHash);
      return rawCodeMatches || hashedCodeMatches;
    });
    return codeMatches
      ? "organization_not_found"
      : "code_hash_mismatch";
  };
  const invalidChallengeResponse = () => ({
    success: true,
    message: "If the supplied details match an active organization, an OTP has been sent to its verified official email.",
  });
  const invalidOtpResponse = () => ({
    success: false,
    message: "The OTP is invalid or expired. Request a new one and try again.",
  });

  const requestOrganizationLoginOtp = async (req, res) => {
    const body = req.body;
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((field) => !["organizationCode", "email"].includes(field))
    ) {
      return res.status(400).json({ success: false, message: "Organization Code and official email are required" });
    }
    const code = typeof body.organizationCode === "string" ? body.organizationCode.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!code || code.length > 128 || !emailPattern.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, message: "Organization Code and official email are required" });
    }

    const challengeId = new mongooseInstance.Types.ObjectId();
    try {
      const codeValues = [...new Set([code, code.toUpperCase()])];
      const codeHashes = codeValues.map((value) => hashOrganizationCode(value, secret()));
      const organization = await OrganizationModel.findOne({
        officialEmail: email,
        officialEmailVerifiedAt: { $type: "date" },
        isActive: { $ne: false },
        approvalStatus: "approved",
        $or: [
          { organizationCode: { $in: codeValues.map((value) => value.toUpperCase()) } },
          { organizationCodeHash: { $in: codeHashes } },
          { legacyOrganizationCodeHash: { $in: codeHashes } },
        ],
      }).select("adminId officialEmail name").lean();
      if (!organization) {
        logRejectedOrganizationChallenge(
          await findOrganizationLookupRejectionReason({ email, codeValues, codeHashes })
        );
      } else if (!organization.adminId) {
        logRejectedOrganizationChallenge("admin_missing");
      } else {
        let admin = null;
        let assignment = null;
        if (mongooseInstance.isValidObjectId(organization.adminId)) {
          [admin, assignment] = await Promise.all([
            UserModel.findOne({
              _id: organization.adminId,
              role: "organizationAdmin",
              isActive: { $ne: false },
              organization: organization._id,
            }).select("+authVersion").lean(),
            OrganizationAdminModel.findOne({
              user: organization.adminId,
              organization: organization._id,
              type: "main",
              status: "active",
            }).lean(),
          ]);
        }
        if (!admin) {
          logRejectedOrganizationChallenge("admin_invalid");
        } else if (!assignment) {
          logRejectedOrganizationChallenge("main_assignment_missing");
        } else {
          const otp = String(loginOtpGenerator());
          if (!/^\d{6}$/.test(otp)) {
            throw new Error("Organization login OTP generator returned an invalid code");
          }
          const sentAt = now();
          const session = await mongooseInstance.startSession();
          try {
            await session.withTransaction(async () => {
              await LoginOtpModel.updateMany(
                { organization: organization._id, active: true },
                { $set: { active: false, invalidatedAt: sentAt } },
                { session }
              );
              await LoginOtpModel.create([{
                _id: challengeId,
                organization: organization._id,
                intendedEmail: organization.officialEmail,
                otpHash: loginOtpHash(String(challengeId), organization.officialEmail, otp, secret()),
                expiresAt: new Date(sentAt.getTime() + 5 * 60 * 1000),
                lastSentAt: sentAt,
                attempts: 0,
                active: true,
              }], { session });
            });
          } finally {
            await session.endSession();
          }
          try {
            await emailSender({
              to: organization.officialEmail,
              subject: "Your AVONEX Organization Admin login code",
              heading: "Verify your organization sign-in",
              message: `Your AVONEX login OTP is ${otp}. It expires in 5 minutes and can be used once. If you did not request this code, you can ignore this email.`,
            });
            logAuthenticationEvent("info", "organization.auth.otp_sent");
          } catch (error) {
            await LoginOtpModel.updateOne(
              { _id: challengeId, active: true },
              { $set: { active: false, invalidatedAt: now() } }
            );
            logger.error(
              "Organization login OTP delivery failed:",
              error instanceof Error ? error.name : "UnknownError"
            );
          }
        }
      }
    } catch (error) {
      logger.error(
        "Organization login OTP request failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
    }

    return res.status(202).json({
      success: true,
      challengeId: String(challengeId),
      ...invalidChallengeResponse(),
    });
  };

  const resendOrganizationLoginOtp = async (req, res) => {
    const { challengeId } = req.body || {};
    if (!mongooseInstance.isValidObjectId(challengeId)) {
      return res.status(200).json(invalidChallengeResponse());
    }
    const sentAt = now();
    const previousChallenge = await LoginOtpModel.findOne({
      _id: challengeId,
      active: true,
      expiresAt: { $gt: sentAt },
      attempts: { $lt: 5 },
      lastSentAt: { $lte: new Date(sentAt.getTime() - 60_000) },
    }).select("organization intendedEmail lastSentAt").lean();
    if (!previousChallenge) {
      return res.status(200).json(invalidChallengeResponse());
    }
    const otp = String(loginOtpGenerator());
    if (!/^\d{6}$/.test(otp)) {
      throw new Error("Organization login OTP generator returned an invalid code");
    }
    const challenge = await LoginOtpModel.findOneAndUpdate(
      {
        _id: challengeId,
        active: true,
        expiresAt: { $gt: sentAt },
        attempts: { $lt: 5 },
        lastSentAt: { $lte: new Date(sentAt.getTime() - 60_000) },
      },
      {
        $set: {
          otpHash: loginOtpHash(
            String(challengeId),
            previousChallenge.intendedEmail,
            otp,
            secret()
          ),
          expiresAt: new Date(sentAt.getTime() + 5 * 60 * 1000),
          lastSentAt: sentAt,
          attempts: 0,
        },
      },
      { returnDocument: "after" }
    ).select("+otpHash").lean();
    if (!challenge) return res.status(200).json(invalidChallengeResponse());

    try {
      const organization = await OrganizationModel.findOne({
        _id: challenge.organization,
        officialEmail: challenge.intendedEmail,
        officialEmailVerifiedAt: { $type: "date" },
        isActive: { $ne: false },
        approvalStatus: "approved",
      }).select("officialEmail").lean();
      if (!organization) {
        await LoginOtpModel.updateOne(
          { _id: challenge._id, active: true },
          { $set: { active: false, invalidatedAt: now() } }
        );
        return res.status(200).json(invalidChallengeResponse());
      }
      await emailSender({
        to: organization.officialEmail,
        subject: "Your AVONEX Organization Admin login code",
        heading: "Verify your organization sign-in",
        message: `Your AVONEX login OTP is ${otp}. It expires in 5 minutes and can be used once. If you did not request this code, you can ignore this email.`,
      });
    } catch (error) {
      await LoginOtpModel.updateOne(
        { _id: challenge._id, active: true },
        { $set: { active: false, invalidatedAt: now() } }
      );
      logger.error(
        "Organization login OTP resend failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
    }
    return res.status(200).json(invalidChallengeResponse());
  };

  const verifyOrganizationLoginOtp = async (req, res) => {
    const { challengeId, otp } = req.body || {};
    if (!mongooseInstance.isValidObjectId(challengeId) || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      logAuthenticationEvent("warn", "organization.auth.otp_rejected");
      return res.status(401).json(invalidOtpResponse());
    }

    const currentTime = now();
    const candidateHashQuery = {
      _id: challengeId,
      active: true,
      expiresAt: { $gt: currentTime },
      attempts: { $lt: 5 },
    };
    const challenge = await LoginOtpModel.findOne(candidateHashQuery)
      .select("+otpHash")
      .lean();
    if (!challenge) {
      logAuthenticationEvent("warn", "organization.auth.otp_rejected");
      return res.status(401).json(invalidOtpResponse());
    }
    const expectedOtpHash = loginOtpHash(
      String(challenge._id),
      challenge.intendedEmail,
      otp,
      secret()
    );
    if (!equalHash(challenge.otpHash, expectedOtpHash)) {
      const updated = await LoginOtpModel.findOneAndUpdate(
        { ...candidateHashQuery, attempts: { $lt: 5 } },
        { $inc: { attempts: 1 } },
        { returnDocument: "after" }
      ).lean();
      if (updated?.attempts >= 5) {
        await LoginOtpModel.updateOne(
          { _id: challenge._id, active: true, attempts: { $gte: 5 } },
          { $set: { active: false, invalidatedAt: now() } }
        );
      }
      logAuthenticationEvent("warn", "organization.auth.otp_rejected");
      return res.status(401).json(invalidOtpResponse());
    }

    const consumed = await LoginOtpModel.findOneAndUpdate(
      {
        ...candidateHashQuery,
        otpHash: challenge.otpHash,
        attempts: { $lt: 5 },
      },
      { $set: { active: false, usedAt: now() } },
      { returnDocument: "after" }
    ).lean();
    if (!consumed) {
      logAuthenticationEvent("warn", "organization.auth.otp_rejected");
      return res.status(401).json(invalidOtpResponse());
    }

    try {
      const organization = await OrganizationModel.findOne({
        _id: consumed.organization,
        officialEmail: consumed.intendedEmail,
        officialEmailVerifiedAt: { $type: "date" },
        isActive: { $ne: false },
        approvalStatus: "approved",
      }).select("adminId name officialEmail").lean();
      if (!organization) {
        logAuthenticationEvent("warn", "organization.auth.otp_rejected");
        return res.status(401).json(invalidOtpResponse());
      }
      const admin = await UserModel.findOne({
        _id: organization.adminId,
        role: "organizationAdmin",
        isActive: { $ne: false },
        organization: organization._id,
      }).select("+authVersion").lean();
      if (!admin) {
        logAuthenticationEvent("warn", "organization.auth.otp_rejected");
        return res.status(401).json(invalidOtpResponse());
      }
      const assignment = await OrganizationAdminModel.findOne({
        user: admin._id,
        organization: organization._id,
        type: "main",
        status: "active",
      }).lean();
      if (!assignment) {
        logAuthenticationEvent("warn", "organization.auth.otp_rejected");
        return res.status(401).json(invalidOtpResponse());
      }
      const token = tokenGenerator(String(admin._id), admin.authVersion ?? 0);
      const maxAge = durationToMs(process.env.REFRESH_TOKEN_TTL || "30d");
      const issuedAt = now();
      const refreshSession = await sessions.issueRefreshToken({
        userId: admin._id,
        authVersion: admin.authVersion ?? 0,
        expiresAt: new Date(issuedAt.getTime() + maxAge),
      });
      setRefreshCookie(res, refreshSession.token, maxAge);
      logAuthenticationEvent("info", "organization.auth.success");
      return res.status(200).json({
        success: true,
        message: "Organization login successful",
        token,
        user: {
          id: admin._id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
          organization: organization._id,
          isEmailVerified: admin.isEmailVerified,
          organizationMembershipStatus: "active",
        },
        organization: { id: organization._id, name: organization.name },
      });
    } catch (error) {
      logger.error(
        "Organization OTP authentication failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return res.status(401).json(invalidOtpResponse());
    }
  };

  return {
    createSetup,
    createReissue,
    resendOtp,
    verifyEmail,
    requestOrganizationLoginOtp,
    resendOrganizationLoginOtp,
    verifyOrganizationLoginOtp,
  };
};
