import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import dns from "node:dns/promises";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import Organization from "../models/Organization.js";
import OrganizationApplication from "../models/OrganizationApplication.js";
import OrganizationDomain from "../models/OrganizationDomain.js";
import OrganizationActivationToken from "../models/OrganizationActivationToken.js";
import OrganizationMembership from "../models/OrganizationMembership.js";
import OrganizationAdmin from "../models/OrganizationAdmin.js";
import AdminAuditLog from "../models/AdminAuditLog.js";
import User from "../models/User.js";
import {
  sendOrganizationEmail,
  verifyEmailConfiguration,
} from "../utils/email.js";
import generateToken from "../utils/generateToken.js";
import sessionService, {
  durationToMs,
  setRefreshTokenCookie,
} from "../services/session.service.js";
import {
  generateOrganizationMembershipCode,
  hashOrganizationMembershipCode,
} from "../services/organizationCode.service.js";
import notificationService from "../services/notification.service.js";
import { disconnectUserSockets } from "../realtime/tracking.socket.js";
import { runAuditedAdminAction } from "../services/adminAudit.service.js";

const domainPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const strongPassword = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
const types = new Set([
  "college", "university", "school", "company", "it_company", "startup",
  "government", "private_institution", "educational_institution", "institution",
  "institute", "corporate_company", "other",
]);

const normalizeDomain = (value) => String(value || "")
  .trim()
  .toLowerCase()
  .replace(/^https?:\/\//, "")
  .replace(/^www\./, "")
  .split("/")[0]
  .replace(/\.$/, "");

const codeHash = (code, secret = process.env.JWT_SECRET) =>
  createHmac("sha256", secret || "avonex-development-domain-secret")
    .update(code)
    .digest("hex");

const referenceId = () =>
  `AVX-${randomBytes(5).toString("hex").toUpperCase()}`;

const createOrganizationCode = () =>
  `AVX-ORG-${randomBytes(10).toString("hex").toUpperCase()}`;

const getOrganizationLoginUrl = (env = process.env) => {
  const url = new URL(env.FRONTEND_URL || "http://localhost:5173");
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new TypeError("FRONTEND_URL must use HTTP or HTTPS");
  }
  url.pathname = "/organization/login";
  url.search = "";
  url.hash = "";
  return url.toString();
};

export const getDnsVerificationRecordName = (domain) =>
  `_avonex-verification.${normalizeDomain(domain)}`;

export const getDnsVerificationTxtValue = (token) =>
  `avonex-domain-verification=${token}`;

const safeApplication = (application) => ({
  id: application._id,
  referenceId: application.referenceId,
  status: application.status,
  organizationName: application.organizationName,
  organizationType: application.organizationType,
  website: application.website || null,
  logoUrl: application.logoUrl || null,
  officialDomain: application.officialDomain,
  contactEmail: application.contactEmail,
  contactPhone: application.contactPhone,
  country: application.country,
  state: application.state,
  city: application.city,
  address: application.address,
  description: application.description || null,
  representativeName: application.representativeName,
  designation: application.designation,
  representativeEmail: application.representativeEmail,
  representativePhone: application.representativePhone,
  approximateMembers: application.approximateMembers || null,
  verificationDocuments: application.verificationDocuments || [],
  reasonForJoining: application.reasonForJoining,
  additionalInformation: application.additionalInformation || null,
  organization: application.organization || null,
  rejectionReason: application.rejectionReason || null,
  approvalEmailStatus: application.approvalEmailStatus || "not_sent",
  approvalEmailAttempts: application.approvalEmailAttempts || 0,
  approvalEmailSentAt: application.approvalEmailSentAt || null,
  approvalEmailError: application.approvalEmailStatus === "failed"
    ? "Email delivery failed. Check Gmail API settings and retry."
    : null,
  reviewedAt: application.reviewedAt || null,
  statusHistory: application.statusHistory || [],
  createdAt: application.createdAt,
  updatedAt: application.updatedAt,
});

export const createOrganizationOnboardingController = ({
  ApplicationModel = OrganizationApplication,
  OrganizationModel = Organization,
  DomainModel = OrganizationDomain,
  ActivationModel = OrganizationActivationToken,
  MembershipModel = OrganizationMembership,
  OrganizationAdminModel = OrganizationAdmin,
  AuditModel = AdminAuditLog,
  UserModel = User,
  emailSender = sendOrganizationEmail,
  emailVerifier = verifyEmailConfiguration,
  dnsResolver = dns,
  mongooseInstance = mongoose,
  tokenGenerator = generateToken,
  sessions = sessionService,
  setRefreshCookie = setRefreshTokenCookie,
  logger = console,
  notifications = notificationService,
  membershipCodeGenerator = generateOrganizationMembershipCode,
  membershipCodeHasher = hashOrganizationMembershipCode,
} = {}) => {
  const submitApplication = async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({ success: false, message: "A valid application is required" });
    }
    const requiredStrings = [
      "organizationName", "organizationType", "website", "logoUrl",
      "contactEmail", "contactPhone",
      "country", "state", "city", "address", "representativeName",
      "description", "designation", "representativeEmail", "representativePhone",
      "reasonForJoining", "additionalInformation",
    ];
    for (const field of requiredStrings) {
      if (typeof body[field] !== "string" || !body[field].trim()) {
        return res.status(400).json({ success: false, message: `${field} is required` });
      }
    }
    if (!types.has(body.organizationType)) {
      return res.status(400).json({ success: false, message: "Invalid organization type" });
    }
    if (
      typeof body.password !== "string" ||
      typeof body.confirmPassword !== "string" ||
      body.password !== body.confirmPassword ||
      !strongPassword.test(body.password)
    ) {
      return res.status(400).json({
        success: false,
        message: "A strong password and matching confirmation are required",
      });
    }
    const domain = normalizeDomain(body.officialDomain);
    if (domain && !domainPattern.test(domain)) {
      return res.status(400).json({ success: false, message: "Enter a valid email domain or leave it blank" });
    }
    const contactEmail = body.contactEmail.trim().toLowerCase();
    const representativeEmail = body.representativeEmail.trim().toLowerCase();
    if (!emailPattern.test(contactEmail) || !emailPattern.test(representativeEmail)) {
      return res.status(400).json({ success: false, message: "A valid contact and representative email are required" });
    }
    if (!/^https?:\/\/[^\s]+$/i.test(body.website)) {
      return res.status(400).json({ success: false, message: "Website must be a valid HTTP or HTTPS URL" });
    }
    if (!/^https?:\/\/[^\s]+$/i.test(body.logoUrl)) {
      return res.status(400).json({ success: false, message: "Organization logo must be a valid HTTP or HTTPS URL" });
    }
    const approximateMembers = Number(body.approximateMembers);
    if (!Number.isInteger(approximateMembers) || approximateMembers < 1 || approximateMembers > 100000000) {
      return res.status(400).json({ success: false, message: "A valid approximate member count is required" });
    }
    if (body.verificationDocuments !== undefined) {
      if (
        !Array.isArray(body.verificationDocuments) ||
        body.verificationDocuments.length < 1 ||
        body.verificationDocuments.length > 10 ||
        body.verificationDocuments.some((document) =>
          typeof document !== "string" ||
          !/^https?:\/\/[^\s]+$/i.test(document)
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Provide 1 to 10 HTTP or HTTPS verification document URLs",
        });
      }
    }
    if (
      !Array.isArray(body.verificationDocuments) ||
      body.verificationDocuments.length < 1
    ) {
      return res.status(400).json({
        success: false,
        message: "At least one verification document is required",
      });
    }

    try {
      const duplicateName = await OrganizationModel.findOne({
        name: { $regex: `^${body.organizationName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
      }).lean();
      const duplicateApplication = await ApplicationModel.findOne({
        organizationName: { $regex: `^${body.organizationName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
        status: { $nin: ["rejected"] },
      }).lean();
      if (duplicateName || duplicateApplication) {
        return res.status(409).json({
          success: false,
          code: "DUPLICATE_ORGANIZATION_APPLICATION",
          message: "An organization or application already uses this name",
        });
      }
      const application = await ApplicationModel.create({
        referenceId: referenceId(),
        status: "pending",
        organizationName: body.organizationName.trim(),
        organizationType: body.organizationType,
        website: body.website?.trim() || undefined,
        logoUrl: body.logoUrl?.trim() || undefined,
        verificationDocuments: Array.isArray(body.verificationDocuments)
          ? body.verificationDocuments.map((document) => document.trim())
          : [],
        ...(domain ? { officialDomain: domain } : {}),
        contactEmail,
        contactPhone: body.contactPhone.trim(),
        country: body.country.trim(),
        state: body.state.trim(),
        city: body.city.trim(),
        address: body.address.trim(),
        description: typeof body.description === "string" ? body.description.trim() : "",
        representativeName: body.representativeName.trim(),
        designation: body.designation.trim(),
        representativeEmail,
        representativePhone: body.representativePhone.trim(),
        approximateMembers,
        reasonForJoining: body.reasonForJoining.trim(),
        additionalInformation: body.additionalInformation.trim(),
        organizationPasswordHash: await bcrypt.hash(body.password, 12),
        statusHistory: [{ status: "pending", note: "Application submitted", at: new Date() }],
      });
      await emailSender({
        to: representativeEmail,
        subject: "Organization application submitted",
        heading: "Application received",
        message: `${application.organizationName} was submitted for review. Reference: ${application.referenceId}.`,
      });
      return res.status(201).json({
        success: true,
        referenceId: application.referenceId,
        message: "Your organization request has been submitted successfully. Our AVONEX team will review your application.",
        status: application.status,
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ success: false, message: "A duplicate organization application already exists" });
      }
      logger.error("Organization application submission error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to submit organization application" });
    }
  };

  const checkApplicationStatus = async (req, res) => {
    const referenceIdValue = typeof req.query.referenceId === "string" ? req.query.referenceId.trim().toUpperCase() : "";
    const email = typeof req.query.email === "string" ? req.query.email.trim().toLowerCase() : "";
    if (!/^AVX-[A-F0-9]{10}$/i.test(referenceIdValue) || !emailPattern.test(email)) {
      return res.status(400).json({ success: false, message: "A valid reference ID and applicant email are required" });
    }
    const application = await ApplicationModel.findOne({
      referenceId: referenceIdValue.toUpperCase(),
      $or: [{ representativeEmail: email }, { contactEmail: email }],
    }).lean();
    if (!application) return res.status(404).json({ success: false, message: "Application not found" });
    return res.status(200).json({
      success: true,
      application: {
        referenceId: application.referenceId,
        organizationName: application.organizationName,
        status: application.status,
        rejectionReason: application.rejectionReason || null,
        additionalInformation: application.additionalInformation || null,
        updatedAt: application.updatedAt,
      },
    });
  };

  const respondToInformationRequest = async (req, res) => {
    const { referenceId: ref, email, additionalInformation } = req.body || {};
    if (
      typeof ref !== "string" ||
      typeof email !== "string" ||
      typeof additionalInformation !== "string" ||
      additionalInformation.trim().length < 10 ||
      additionalInformation.trim().length > 2000
    ) {
      return res.status(400).json({ success: false, message: "Provide the reference, applicant email, and at least 10 characters of additional information" });
    }
    const application = await ApplicationModel.findOne({
      referenceId: ref.trim().toUpperCase(),
      representativeEmail: email.trim().toLowerCase(),
      status: "additional_information_required",
    });
    if (!application) return res.status(404).json({ success: false, message: "Information request or application was not found" });
    application.additionalInformation = additionalInformation.trim();
    application.status = "under_review";
    application.statusHistory.push({ status: "under_review", note: "Applicant supplied additional information", at: new Date() });
    await application.save();
    return res.status(200).json({ success: true, message: "Additional information submitted", status: application.status });
  };

  const listApplications = async (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const rawStatus = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const statuses = rawStatus ? rawStatus.split(",").map((value) => value.trim()) : [];
    const rawEmailStatus = typeof req.query.emailStatus === "string"
      ? req.query.emailStatus.trim()
      : "";
    const emailStatuses = rawEmailStatus
      ? rawEmailStatus.split(",").map((value) => value.trim())
      : [];
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const filter = {};
    if (rawStatus) {
      const allowedStatuses = new Set([
        "pending",
        "under_review",
        "additional_information_required",
        "approved",
        "rejected",
        "suspended",
      ]);
      if (!statuses.length || statuses.some((status) => !allowedStatuses.has(status))) {
        return res.status(400).json({ success: false, message: "Invalid application status" });
      }
      filter.status = statuses.length === 1 ? statuses[0] : { $in: statuses };
    }
    if (rawEmailStatus) {
      const allowedEmailStatuses = new Set(["not_sent", "pending", "sending", "sent", "failed"]);
      if (emailStatuses.some((status) => !allowedEmailStatuses.has(status))) {
        return res.status(400).json({ success: false, message: "Invalid approval email status" });
      }
      filter.approvalEmailStatus = emailStatuses.length === 1
        ? emailStatuses[0]
        : { $in: emailStatuses };
    }
    if (search) {
      const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ organizationName: pattern }, { officialDomain: pattern }, { representativeEmail: pattern }, { referenceId: pattern }];
    }
    const [applications, total] = await Promise.all([
      ApplicationModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      ApplicationModel.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, applications: applications.map(safeApplication), page, limit, total, totalPages: Math.ceil(total / limit) });
  };

  const getApplication = async (req, res) => {
    const application = await ApplicationModel.findById(req.params.applicationId).lean();
    if (!application) return res.status(404).json({ success: false, message: "Application not found" });
    return res.status(200).json({ success: true, application: safeApplication(application) });
  };

  const deliverApprovalEmail = async (applicationId, { retry = false } = {}) => {
    let application;
    try {
      application = await ApplicationModel.findOneAndUpdate(
        {
          _id: applicationId,
          status: "approved",
          approvalEmailStatus: { $in: retry ? ["pending", "failed"] : ["pending"] },
        },
        {
          $set: {
            approvalEmailStatus: "sending",
            approvalEmailLastAttemptAt: new Date(),
            approvalEmailErrorCode: null,
          },
          $inc: { approvalEmailAttempts: 1 },
        },
        { returnDocument: "after" }
      );
    } catch (error) {
      logger.error(
        "Organization approval email claim failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      return { status: "pending", application: null };
    }

    if (!application) {
      const current = await ApplicationModel.findById(applicationId).lean();
      return {
        status: current?.approvalEmailStatus || "not_sent",
        application: current,
      };
    }

    let errorCode = "DELIVERY_FAILED";
    try {
      let verification;
      try {
        verification = await emailVerifier();
      } catch {
        errorCode = "SMTP_NOT_READY";
        throw new Error("Gmail API verification failed");
      }
      if (!verification?.ready) {
        errorCode = "SMTP_NOT_READY";
        throw new Error("Gmail API is not ready");
      }

      const organization = await OrganizationModel.findById(application.organization)
        .select("organizationCode")
        .lean();
      if (!organization?.organizationCode) {
        errorCode = "ORGANIZATION_CODE_UNAVAILABLE";
        throw new Error("Approved organization code is unavailable");
      }

      const loginUrl = getOrganizationLoginUrl();
      await emailSender({
        to: application.contactEmail,
        subject: "Organization approved",
        heading: `${application.organizationName} is approved`,
        message: `AVONEX approved ${application.organizationName}. Your Organization Code is ${organization.organizationCode}. Sign in at ${loginUrl} using this code and the password you chose during registration.`,
        actionText: "Open Organization Sign In",
        actionUrl: loginUrl,
      });

      const sent = await ApplicationModel.findOneAndUpdate(
        {
          _id: applicationId,
          status: "approved",
          approvalEmailStatus: "sending",
        },
        {
          $set: {
            approvalEmailStatus: "sent",
            approvalEmailSentAt: new Date(),
            approvalEmailErrorCode: null,
          },
        },
        { returnDocument: "after" }
      );
      return { status: sent ? "sent" : "sending", application: sent || application };
    } catch (error) {
      logger.error(
        "Organization approval email delivery failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
      let failed;
      try {
        failed = await ApplicationModel.findOneAndUpdate(
          {
            _id: applicationId,
            status: "approved",
            approvalEmailStatus: "sending",
          },
          {
            $set: {
              approvalEmailStatus: "failed",
              approvalEmailErrorCode: errorCode,
            },
          },
          { returnDocument: "after" }
        );
      } catch (stateError) {
        logger.error(
          "Organization approval email status update failed:",
          stateError instanceof Error ? stateError.name : "UnknownError"
        );
      }
      return { status: failed ? "failed" : "sending", application: failed || application };
    }
  };

  const retryApprovalEmail = async (req, res) => {
    const application = await ApplicationModel.findById(req.params.applicationId).lean();
    if (!application) {
      return res.status(404).json({ success: false, message: "Application not found" });
    }
    if (application.status !== "approved") {
      return res.status(409).json({
        success: false,
        message: "Only approved organization applications can send an approval email",
      });
    }
    if (!["pending", "failed"].includes(application.approvalEmailStatus)) {
      return res.status(409).json({
        success: false,
        message: application.approvalEmailStatus === "sent"
          ? "The approval email was already accepted by the email provider"
          : "The approval email is already being processed",
      });
    }

    const delivery = await deliverApprovalEmail(application._id, { retry: true });
    try {
      await AuditModel.create([{
        admin: req.user._id,
        organization: application.organization || undefined,
        action: "organization.approval_email.retry",
        entityType: "organizationApplication",
        entityId: application._id,
        previousStatus: application.approvalEmailStatus,
        newStatus: delivery.status,
        reason: "Super Admin retried the approval email",
        fieldsChanged: ["approvalEmailStatus", "approvalEmailAttempts"],
      }]);
    } catch (error) {
      logger.error(
        "Organization approval email retry audit failed:",
        error instanceof Error ? error.name : "UnknownError"
      );
    }
    if (delivery.status !== "sent") {
      return res.status(delivery.status === "sending" ? 409 : 502).json({
        success: false,
        emailRetryable: delivery.status !== "sending",
        message: delivery.status === "sending"
          ? "The approval email is already being processed"
          : "The organization is approved, but the code email could not be sent. Check Gmail API configuration and retry.",
        application: delivery.application ? safeApplication(delivery.application) : undefined,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Approval email accepted by the email provider",
      application: safeApplication(delivery.application),
    });
  };

  const legacyUpdateApplicationStatus = async (req, res) => {
    const { status, reason, note } = req.body || {};
    if (!["under_review", "additional_information_required", "approved", "rejected"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid application status" });
    }
    if (status === "approved") {
      return res.status(409).json({
        success: false,
        code: "LEGACY_ORGANIZATION_APPROVAL_DISABLED",
        message: "Legacy public applications cannot issue organization access. Verify the official email through Platform Owner organization setup instead.",
      });
    }
    if (status === "rejected" && (typeof reason !== "string" || reason.trim().length < 5)) {
      return res.status(400).json({ success: false, message: "A rejection reason is required" });
    }
    const session = await mongooseInstance.startSession();
    let application;
    let organizationCode;
    let membershipCode;
    let previousStatus;
    try {
      await session.withTransaction(async () => {
        application = await ApplicationModel.findById(req.params.applicationId)
          .select("+organizationPasswordHash")
          .session(session);
        if (!application) {
          throw Object.assign(new Error("Application not found"), { statusCode: 404 });
        }
        if (!["pending", "under_review", "additional_information_required"].includes(application.status)) {
          throw Object.assign(new Error("This application has already been decided"), { statusCode: 409 });
        }
        previousStatus = application.status;
        if (status === "approved") {
          organizationCode = createOrganizationCode();
          membershipCode = membershipCodeGenerator();
          const [organization] = await OrganizationModel.create([{
            name: application.organizationName,
            type: application.organizationType,
            description: application.description,
            logoUrl: application.logoUrl,
            country: application.country,
            state: application.state,
            city: application.city,
            address: application.address,
            website: application.website,
            officialEmail: application.contactEmail,
            supportEmail: application.contactEmail,
            contactPerson: application.representativeName,
            contactPhone: application.contactPhone,
            organizationCode,
            membershipCodeHash: membershipCodeHasher(membershipCode),
            ...(application.organizationPasswordHash
              ? { organizationPasswordHash: application.organizationPasswordHash }
              : {}),
            allowedDomains: [],
            verifiedDomains: [],
            domainVerificationStatus: "pending",
            approvalStatus: "approved",
            isActive: true,
          }], { session });
          if (application.organizationPasswordHash) {
            let mainAdmin = await UserModel.findOne({
              email: application.representativeEmail,
            }).select("+authVersion").session(session);
            if (mainAdmin?.role === "superAdmin") {
              throw Object.assign(new Error("The representative email belongs to a Super Admin and cannot be assigned as an organization administrator"), { statusCode: 409 });
            }
            if (mainAdmin) {
              if (
                mainAdmin.isActive === false ||
                (mainAdmin.organization && String(mainAdmin.organization) !== String(organization._id))
              ) {
                throw Object.assign(new Error("The representative email is already assigned to another or inactive account"), { statusCode: 409 });
              }
              mainAdmin.name = application.representativeName;
              mainAdmin.phone = application.representativePhone;
              mainAdmin.password = application.organizationPasswordHash;
              mainAdmin.authVersion = (mainAdmin.authVersion ?? 0) + 1;
              mainAdmin.role = "organizationAdmin";
              mainAdmin.organization = organization._id;
              mainAdmin.organizationEmailVerified = false;
              mainAdmin.organizationMembershipStatus = "active";
              mainAdmin.isActive = true;
              await mainAdmin.save({ session });
            } else {
              [mainAdmin] = await UserModel.create([{
                name: application.representativeName,
                email: application.representativeEmail,
                phone: application.representativePhone,
                password: application.organizationPasswordHash,
                role: "organizationAdmin",
                organization: organization._id,
                verificationStatus: "not_submitted",
                isEmailVerified: true,
                organizationEmailVerified: false,
                organizationMembershipStatus: "active",
                isActive: true,
              }], { session });
            }
            organization.adminId = mainAdmin._id;
            await organization.save({ session });
            await MembershipModel.findOneAndUpdate(
              { user: mainAdmin._id, organization: organization._id },
              {
                $set: {
                  organizationEmail: mainAdmin.email,
                  status: "active",
                  emailVerified: false,
                  verificationSource: "admin",
                },
              },
              { upsert: true, setDefaultsOnInsert: true, session }
            );
            await OrganizationAdminModel.findOneAndUpdate(
              { user: mainAdmin._id, organization: organization._id },
              { $set: { type: "main", status: "active", permissions: [], assignedBy: req.user._id } },
              { upsert: true, setDefaultsOnInsert: true, runValidators: true, session }
            );
          }
          await AuditModel.create([{
            admin: req.user._id,
            organization: organization._id,
            action: "organization.membership_code.rotate",
            entityType: "organizationMembershipCode",
            entityId: organization._id,
            previousStatus: null,
            newStatus: "active",
            reason: "Initial membership code generated during organization approval",
            fieldsChanged: ["membershipCodeHash"],
          }], { session });
          application.organization = organization._id;
        }
        application.status = status;
        if (status === "approved") {
          application.approvalEmailStatus = "pending";
          application.approvalEmailAttempts = application.approvalEmailAttempts || 0;
          application.approvalEmailErrorCode = undefined;
        }
        if (status === "rejected") application.organizationPasswordHash = undefined;
        application.reviewedBy = req.user._id;
        application.reviewedAt = new Date();
        if (reason) application.rejectionReason = reason.trim();
        application.statusHistory.push({
          status,
          note: typeof note === "string" ? note.trim() : reason?.trim() || "",
          actor: req.user._id,
          at: new Date(),
        });
        await application.save({ session });
        await AuditModel.create([{
          admin: req.user._id,
          organization: application.organization || undefined,
          action: status === "approved" ? "organization.create" : "organization.update",
          entityType: "organization",
          entityId: application.organization || application._id,
          previousStatus,
          newStatus: status,
          reason: reason || note,
          fieldsChanged: ["applicationStatus"],
        }], { session });
      });
    } catch (error) {
      if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
      if (error.code === 11000) {
        return res.status(409).json({
          success: false,
          code: error.keyPattern?.organizationCode
            ? "ORGANIZATION_CODE_COLLISION"
            : "ORGANIZATION_APPLICATION_CONFLICT",
          message: "The application could not be approved because of a conflicting organization record. Please retry the review.",
        });
      }
      throw error;
    } finally {
      await session.endSession();
    }

    if (status === "approved") {
      const delivery = await deliverApprovalEmail(application._id);
      if (delivery.status !== "sent") {
        return res.status(delivery.status === "sending" ? 409 : 502).json({
          success: false,
          applicationApproved: true,
          emailRetryable: delivery.status !== "sending",
          message: delivery.status === "sending"
            ? "The organization is approved and its approval email is being processed"
            : "The organization is approved, but the code email could not be sent. Check Gmail API configuration and retry.",
          application: delivery.application
            ? safeApplication(delivery.application)
            : safeApplication(application),
        });
      }
      try {
        await emailSender({
          to: application.representativeEmail,
          subject: "Organization Membership Code",
          heading: `${application.organizationName} membership requests`,
          message: `Your Organization Membership Code is ${membershipCode}. Share it only with people you authorize to request membership. Every request still requires your approval.`,
        });
      } catch (error) {
        logger.error(
          "Organization Membership Code delivery failed:",
          error instanceof Error ? error.name : "UnknownError"
        );
        return res.status(502).json({
          success: false,
          applicationApproved: true,
          membershipCodeDeliveryFailed: true,
          message: "The organization is approved, but its membership code email failed. The Main Admin can rotate the code from Organization Settings to receive a new one.",
        });
      }
      return res.status(200).json({
        success: true,
        message: "Organization approved and code email accepted by the email provider",
        application: safeApplication(delivery.application),
      });
    }

    const recipients = [...new Set([application.contactEmail, application.representativeEmail])];
    await Promise.all(recipients.map(async (to) => {
      try {
        await emailSender({
          to,
          subject: status === "rejected" ? "Organization application rejected" : "Organization application update",
          heading: "Application status updated",
          message: status === "rejected"
            ? `Your application was rejected. ${reason || "Please contact AVONEX support."}`
            : "AVONEX needs additional information or has placed your application under review.",
        });
      } catch (error) {
        logger.error("Organization application notification error:", error.message);
      }
    }));
    return res.status(200).json({ success: true, message: "Application status updated", application: safeApplication(application) });
  };

  const organizationStatistics = async (req, res) => {
    const [
      total,
      active,
      pending,
      underReview,
      additionalInformation,
      rejected,
      suspended,
      members,
      approvalEmailsNeedingRetry,
    ] = await Promise.all([
      OrganizationModel.countDocuments({}),
      OrganizationModel.countDocuments({ isActive: true, approvalStatus: "approved" }),
      ApplicationModel.countDocuments({ status: "pending" }),
      ApplicationModel.countDocuments({ status: "under_review" }),
      ApplicationModel.countDocuments({ status: "additional_information_required" }),
      ApplicationModel.countDocuments({ status: "rejected" }),
      OrganizationModel.countDocuments({ approvalStatus: "suspended" }),
      UserModel.countDocuments({ organization: { $ne: null } }),
      ApplicationModel.countDocuments({
        status: "approved",
        approvalEmailStatus: { $in: ["pending", "failed"] },
      }),
    ]);
    return res.status(200).json({
      success: true,
      statistics: {
        totalOrganizations: total,
        activeOrganizations: active,
        pendingRequests: pending,
        underReviewRequests: underReview,
        additionalInformationRequests: additionalInformation,
        rejectedRequests: rejected,
        suspendedOrganizations: suspended,
        registeredOrganizationMembers: members,
        approvalEmailsNeedingRetry,
      },
    });
  };

  const manageDomain = async (req, res) => {
    const { organizationId } = req.params;
    const { domain, action = "add", reason } = req.body || {};
    if (!mongooseInstance.isValidObjectId(organizationId)) {
      return res.status(400).json({ success: false, message: "Invalid organization ID" });
    }
    const organization = await OrganizationModel.findById(organizationId);
    if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
    const normalized = normalizeDomain(domain);
    if (!domainPattern.test(normalized)) {
      return res.status(400).json({ success: false, message: "A valid official email domain is required" });
    }
    if (!["add", "generate_dns", "dns_verify", "verify", "activate", "deactivate", "remove"].includes(action)) {
      return res.status(400).json({ success: false, message: "Invalid domain action" });
    }
    if (action === "add") {
      const conflict = await DomainModel.findOne({ domain: normalized });
      if (conflict) return res.status(409).json({ success: false, message: "This domain is already assigned" });
      await DomainModel.create({
        organization: organization._id,
        domain: normalized,
        isActive: false,
        verificationStatus: "pending",
      });
    } else {
      const record = await DomainModel.findOne({ organization: organization._id, domain: normalized });
      if (!record) return res.status(404).json({ success: false, message: "Domain not found for this organization" });
      if (action === "generate_dns") {
        const token = `avx_${randomBytes(24).toString("hex")}`;
        record.verificationStatus = "pending";
        record.isActive = false;
        record.verificationMethod = "dns_txt";
        record.verificationTokenHash = codeHash(token);
        record.dnsRecordName = getDnsVerificationRecordName(normalized);
        record.dnsVerificationTokenExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await record.save();
        await AuditModel.create({
          admin: req.user._id,
          organization: organization._id,
          action: "organization.domain.verify",
          entityType: "organization",
          entityId: organization._id,
          newStatus: "dns_token_generated",
          fieldsChanged: ["dnsVerificationToken"],
        });
        return res.status(200).json({
          success: true,
          message: "DNS TXT verification record generated",
          dnsVerification: {
            recordName: record.dnsRecordName,
            recordType: "TXT",
            recordValue: getDnsVerificationTxtValue(token),
            expiresAt: record.dnsVerificationTokenExpiresAt,
          },
        });
      } else if (action === "dns_verify") {
        if (
          record.verificationStatus === "verified" ||
          record.isActive
        ) {
          return res.status(200).json({ success: true, message: "Domain is already verified" });
        }
        if (
          !record.verificationTokenHash ||
          !record.dnsRecordName ||
          !record.dnsVerificationTokenExpiresAt ||
          record.dnsVerificationTokenExpiresAt.getTime() <= Date.now()
        ) {
          return res.status(400).json({
            success: false,
            code: "DNS_VERIFICATION_NOT_READY",
            message: "Generate a DNS TXT verification record before retrying",
          });
        }
        let txtRecords;
        try {
          txtRecords = await dnsResolver.resolveTxt(record.dnsRecordName);
        } catch (error) {
          if (["ENODATA", "ENOTFOUND", "ETIMEOUT", "ECONNREFUSED"].includes(error.code)) {
            return res.status(400).json({
              success: false,
              code: "DNS_RECORD_NOT_FOUND",
              message: "The required TXT record was not found or DNS has not propagated",
            });
          }
          throw error;
        }
        const flattened = txtRecords.flat().map((value) => String(value).trim());
        const matchingValue = flattened.find((value) => {
          const prefix = "avonex-domain-verification=";
          if (!value.startsWith(prefix)) return false;
          const token = value.slice(prefix.length);
          const actual = Buffer.from(codeHash(token), "hex");
          const expected = Buffer.from(record.verificationTokenHash, "hex");
          return actual.length === expected.length && timingSafeEqual(actual, expected);
        });
        if (!matchingValue) {
          return res.status(400).json({
            success: false,
            code: "DNS_RECORD_MISMATCH",
            message: "DNS TXT record does not match the verification token",
          });
        }
        record.verificationStatus = "verified";
        record.verificationMethod = "dns_txt";
        record.isActive = true;
        record.verifiedAt = new Date();
        record.verifiedBy = req.user._id;
        record.verificationTokenHash = undefined;
        record.dnsVerificationTokenExpiresAt = undefined;
      } else if (action === "verify") {
        if (typeof reason !== "string" || reason.trim().length < 10) {
          return res.status(400).json({ success: false, message: "Provide at least 10 characters of verification evidence" });
        }
        record.verificationStatus = "verified";
        record.verificationMethod = "manual_superadmin";
        record.isActive = true;
        record.verifiedAt = new Date();
        record.verifiedBy = req.user._id;
      } else if (action === "activate") {
        if (record.verificationStatus !== "verified") {
          return res.status(400).json({ success: false, message: "The domain must be verified before activation" });
        }
        record.isActive = true;
      } else if (action === "deactivate") {
        record.isActive = false;
      } else {
        await DomainModel.deleteOne({ _id: record._id });
      }
      if (action !== "remove") await record.save();
    }
    const domains = await DomainModel.find({ organization: organization._id }).sort({ domain: 1 }).lean();
    organization.allowedDomains = domains.filter((item) => item.isActive).map((item) => item.domain);
    organization.verifiedDomains = domains.filter((item) => item.verificationStatus === "verified").map((item) => item.domain);
    organization.domainVerificationStatus =
      organization.verifiedDomains.length ? "verified" : "pending";
    await organization.save();
    await AuditModel.create({
      admin: req.user._id,
      organization: organization._id,
      action: "organization.domain.verify",
      entityType: "organization",
      entityId: organization._id,
      newStatus: action,
      reason,
      fieldsChanged: ["allowedDomains", "verifiedDomains"],
    });
    return res.status(200).json({ success: true, message: `Domain ${action} completed`, domains });
  };

  const setOrganizationSuspension = async (req, res) => {
    const { organizationId } = req.params;
    const { suspended = true, reason } = req.body || {};
    if (!mongooseInstance.isValidObjectId(organizationId) ||
      typeof suspended !== "boolean" ||
      (suspended && (typeof reason !== "string" || reason.trim().length < 5))) {
      return res.status(400).json({ success: false, message: "Valid organization and suspension reason are required" });
    }
    const organization = await OrganizationModel.findById(organizationId);
    if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
    organization.approvalStatus = suspended ? "suspended" : "approved";
    organization.isActive = !suspended;
    organization.approvalReason = suspended ? reason.trim() : undefined;
    await organization.save();
    await AuditModel.create({
      admin: req.user._id,
      organization: organization._id,
      action: suspended ? "organization.update" : "organization.update",
      entityType: "organization",
      entityId: organization._id,
      previousStatus: suspended ? "approved" : "suspended",
      newStatus: suspended ? "suspended" : "approved",
      reason,
      fieldsChanged: ["approvalStatus", "isActive"],
    });
    await emailSender({
      to: organization.officialEmail,
      subject: suspended ? "Organization suspended" : "Organization reactivated",
      heading: suspended ? "Organization access suspended" : "Organization access restored",
      message: suspended
        ? `Your organization has been suspended. ${reason}`
        : "Your organization has been reactivated and organization access is restored.",
    });
    return res.status(200).json({ success: true, organization });
  };

  const assignMainAdmin = async (req, res) => {
    const { organizationId } = req.params;
    const { name, email, phone, designation } = req.body || {};
    if (!mongooseInstance.isValidObjectId(organizationId) ||
      typeof name !== "string" || !name.trim() ||
      typeof email !== "string" || !emailPattern.test(email.trim()) ||
      typeof phone !== "string" || !phone.trim()) {
      return res.status(400).json({ success: false, message: "Valid organization, name, official email, and phone are required" });
    }
    const organization = await OrganizationModel.findById(organizationId);
    if (!organization || organization.isActive === false || organization.approvalStatus !== "approved") {
      return res.status(403).json({ success: false, message: "Only active approved organizations can receive a Main Admin" });
    }
    const normalizedEmail = email.trim().toLowerCase();
    await ActivationModel.updateMany(
      { organization: organization._id, usedAt: { $exists: false }, invalidatedAt: { $exists: false } },
      { $set: { invalidatedAt: new Date() } }
    );
    const code = `AVX-${randomBytes(12).toString("hex").toUpperCase()}`;
    const activation = await ActivationModel.create({
      organization: organization._id,
      intendedEmail: normalizedEmail,
      intendedName: name.trim(),
      phone: phone.trim(),
      designation: typeof designation === "string" ? designation.trim() : "",
      codeHash: codeHash(code),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      assignedBy: req.user._id,
    });
    await emailSender({
      to: normalizedEmail,
      subject: "Organization activation code",
      heading: `Activate ${organization.name}`,
      message: `Your organization activation code is ${code}. It expires in 24 hours and can be used only once.`,
      actionText: "Activate organization account",
      actionUrl: `${process.env.FRONTEND_URL || ""}/organization/activate`,
    });
    await AuditModel.create({
      admin: req.user._id,
      organization: organization._id,
      action: "organization.update",
      entityType: "organization",
      entityId: organization._id,
      previousStatus: "main_admin_unassigned",
      newStatus: "activation_issued",
      fieldsChanged: ["mainAdminActivation"],
    });
    return res.status(201).json({
      success: true,
      message: "Main Admin activation code issued. The administrator will create the organization password during activation.",
      activation: {
        id: activation._id,
        intendedEmail: activation.intendedEmail,
        expiresAt: activation.expiresAt,
        organization: { id: organization._id, name: organization.name },
      },
    });
  };

  const validateActivation = async (req, res) => {
    const { code, email } = req.body || {};
    if (typeof code !== "string" || typeof email !== "string") {
      return res.status(400).json({ success: false, message: "Activation code and official email are required" });
    }
    const activation = await ActivationModel.findOne({
      intendedEmail: email.trim().toLowerCase(),
      usedAt: { $exists: false },
      invalidatedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    }).select("+codeHash").populate("organization", "name isActive approvalStatus");
    if (!activation) return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_ACTIVATION", message: "Invalid or expired activation code" });
    const expected = Buffer.from(activation.codeHash, "hex");
    const provided = Buffer.from(codeHash(code.trim().toUpperCase()), "hex");
    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_ACTIVATION", message: "Invalid or expired activation code" });
    }
    if (!activation.organization || activation.organization.isActive === false || activation.organization.approvalStatus !== "approved") {
      return res.status(403).json({ success: false, message: "This organization is not active" });
    }
    if (!activation.organization.organizationCode) {
      return res.status(403).json({ success: false, code: "ORGANIZATION_CODE_NOT_ASSIGNED", message: "The organization code has not been assigned yet" });
    }
    return res.status(200).json({
      success: true,
      organization: {
        id: activation.organization._id,
        name: activation.organization.name,
      },
      intendedEmail: activation.intendedEmail,
      expiresAt: activation.expiresAt,
    });
  };

  const activateMainAdmin = async (req, res) => {
    const { code, email, password, confirmPassword } = req.body || {};
    if (
      typeof code !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      password !== confirmPassword ||
      !strongPassword.test(password)
    ) {
      return res.status(400).json({ success: false, message: "Valid activation details and matching strong passwords are required" });
    }
    const activation = await ActivationModel.findOne({
      intendedEmail: email.trim().toLowerCase(),
      usedAt: { $exists: false },
      invalidatedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    }).select("+codeHash");
    if (!activation) return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_ACTIVATION", message: "Invalid or expired activation code" });
    const expected = Buffer.from(activation.codeHash, "hex");
    const provided = Buffer.from(codeHash(code.trim().toUpperCase()), "hex");
    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      return res.status(400).json({ success: false, code: "INVALID_OR_EXPIRED_ACTIVATION", message: "Invalid or expired activation code" });
    }

    const organization = await OrganizationModel.findById(activation.organization);
    if (!organization || organization.isActive === false || organization.approvalStatus !== "approved") {
      return res.status(403).json({ success: false, message: "This organization is not active" });
    }
    if (!organization.organizationCode) {
      return res.status(403).json({ success: false, code: "ORGANIZATION_CODE_NOT_ASSIGNED", message: "The organization code has not been assigned yet" });
    }
    const existing = await UserModel.findOne({ email: activation.intendedEmail }).select("+authVersion");
    if (existing && existing.role === "superAdmin") {
      return res.status(403).json({ success: false, message: "A SuperAdmin account cannot be converted into a Main Admin" });
    }
    const user = existing || new UserModel();
    user.name = existing?.name || activation.intendedName;
    user.email = activation.intendedEmail;
    user.phone = existing?.phone || activation.phone;
    user.password = await bcrypt.hash(password, 12);
    user.role = "organizationAdmin";
    user.organization = organization._id;
    user.isEmailVerified = true;
    user.organizationEmailVerified = false;
    user.organizationMembershipStatus = "active";
    user.isActive = true;
    await user.save();
    organization.adminId = user._id;
    organization.organizationPasswordHash = await bcrypt.hash(password, 12);
    organization.requirePasswordChange = false;
    await organization.save();
    await MembershipModel.findOneAndUpdate(
      { user: user._id, organization: organization._id },
      { $set: { organizationEmail: user.email, status: "active", emailVerified: false, verificationSource: "admin" } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    await OrganizationAdminModel.findOneAndUpdate(
      { user: user._id, organization: organization._id },
      {
        $set: {
          type: "main",
          status: "active",
          permissions: [],
          assignedBy: activation.assignedBy,
        },
      },
      { upsert: true, setDefaultsOnInsert: true, runValidators: true }
    );
    activation.usedAt = new Date();
    activation.usedBy = user._id;
    await activation.save();

    await emailSender({
      to: user.email,
      subject: "Organization activation completed",
      heading: "Organization account activated",
      message: `Your Main Admin account for ${organization.name} is ready. Sign in using Organization Admin Login.`,
    });
    return res.status(200).json({
      success: true,
      message: "Organization account activated successfully",
      organization: { id: organization._id, name: organization.name },
    });
  };

  const setOrganizationCredentials = async (req, res) => {
    return res.status(410).json({
      success: false,
      message: "Organization access codes must be issued through OTP-verified Platform Owner setup",
    });
  };

  const loginOrganization = async (req, res) => {
    logger.warn("organization.auth.legacy_password_login_rejected");
    return res.status(410).json({
      success: false,
      code: "ORGANIZATION_PASSWORD_LOGIN_DISABLED",
      message: "Organization password login is disabled. Use Organization Code and verified official email to sign in with OTP.",
    });
  };

  const revokeMainAdmin = async (req, res) => {
    if (req.user?.role !== "superAdmin") {
      return res.status(403).json({ success: false, message: "SuperAdmin permission required" });
    }
    const { organizationId } = req.params;
    if (!mongooseInstance.isValidObjectId(organizationId)) {
      return res.status(400).json({ success: false, message: "Invalid organization ID" });
    }
    const body = req.body;
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((field) => field !== "reason")
    ) {
      return res.status(400).json({ success: false, message: "Only an audit reason is accepted" });
    }
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 5 || reason.length > 500) {
      return res.status(400).json({ success: false, message: "reason must be between 5 and 500 characters" });
    }
    try {
      const organization = await OrganizationModel.findById(organizationId)
        .select("adminId")
        .lean();
      if (!organization) {
        return res.status(404).json({ success: false, message: "Organization not found" });
      }
      if (!organization.adminId) {
        return res.status(409).json({ success: false, message: "Organization has no assigned Main Admin" });
      }

      const previousAdminId = organization.adminId;
      const revokedOrganization = await runAuditedAdminAction({
        mongoose: mongooseInstance,
        AuditLogModel: AuditModel,
        admin: req.user,
        organization: organizationId,
        action: "organization.main_admin.revoke",
        entityType: "organization",
        entityId: organizationId,
        previousStatus: previousAdminId,
        newStatus: null,
        reason,
        fieldsChanged: [
          "adminId",
          "role",
          "organization",
          "organizationAdminAssignment",
          "membership",
        ],
        operation: async (session) => {
          const current = await OrganizationModel.findById(organizationId)
            .session(session)
            .lean();
          if (
            !current ||
            String(current.adminId || "") !== String(previousAdminId)
          ) {
            throw Object.assign(new Error("Main Admin assignment changed; reload and retry"), {
              statusCode: 409,
            });
          }
          const currentAdmin = await UserModel.findById(previousAdminId)
            .select("role")
            .session(session)
            .lean();
          if (
            !currentAdmin ||
            ["superAdmin", "platformIdentityReviewer"].includes(currentAdmin.role)
          ) {
            throw Object.assign(new Error("Current Main Admin requires manual resolution"), {
              statusCode: 409,
            });
          }
          const userUpdate = await UserModel.updateOne(
            { _id: previousAdminId, role: currentAdmin.role },
            {
              $set: {
                role: "passenger",
                organizationEmailVerified: false,
                organizationMembershipStatus: "unlinked",
              },
              $unset: { organization: 1 },
              $inc: { authVersion: 1 },
            },
            { session }
          );
          if (userUpdate.matchedCount === 0) return null;
          await OrganizationAdminModel.updateMany(
            { organization: organizationId, user: previousAdminId },
            { $set: { status: "revoked" } },
            { session }
          );
          await MembershipModel.updateOne(
            { organization: organizationId, user: previousAdminId },
            { $set: { status: "unlinked", emailVerified: false } },
            { session }
          );
          await ActivationModel.updateMany(
            { organization: organizationId, usedAt: { $exists: false } },
            { $set: { invalidatedAt: new Date() } },
            { session }
          );
          return OrganizationModel.findOneAndUpdate(
            { _id: organizationId, adminId: previousAdminId },
            { $unset: { adminId: 1 } },
            { returnDocument: "after", session }
          ).lean();
        },
      });

      await disconnectUserSockets(previousAdminId);
      await notifications.notifyAfterCommit([{
        recipient: previousAdminId,
        type: "account_security",
        title: "Organization administrator access revoked",
        message: `Your Main Admin access for ${revokedOrganization.name} was revoked.`,
        eventKey: `organization-main-admin:${randomUUID()}:revoked`,
      }]);
      return res.status(200).json({ success: true, message: "Main Admin access revoked" });
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      logger.error("Main Admin revocation error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to revoke Main Admin access" });
    }
  };

  const updateApplicationStatus = async (_req, res) =>
    res.status(410).json({
      success: false,
      code: "LEGACY_ORGANIZATION_APPLICATIONS_READ_ONLY",
      message: "Legacy organization applications are read-only and cannot issue access codes",
    });

  return {
    submitApplication,
    checkApplicationStatus,
    respondToInformationRequest,
    listApplications,
    getApplication,
    updateApplicationStatus,
    organizationStatistics,
    manageDomain,
    setOrganizationSuspension,
    assignMainAdmin,
    setOrganizationCredentials,
    loginOrganization,
    validateActivation,
    activateMainAdmin,
    revokeMainAdmin,
  };
};

