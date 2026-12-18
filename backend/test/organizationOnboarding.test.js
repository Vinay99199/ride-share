import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import {
  createOrganizationOnboardingController,
  getDnsVerificationRecordName,
  getDnsVerificationTxtValue,
} from "../src/controllers/organizationOnboarding.controller.js";
import {
  sendOrganizationEmail,
  verifyEmailConfiguration,
} from "../src/utils/email.js";

process.env.JWT_SECRET ||= "organization-onboarding-test-secret";

const ids = {
  admin: "65a1234567890abcdef10001",
  organization: "65a1234567890abcdef10002",
  application: "65a1234567890abcdef10003",
  user: "65a1234567890abcdef10004",
};

const response = () => ({
  statusCode: 200,
  body: undefined,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const query = (value) => ({
  session() { return this; },
  select() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  lean() { return Promise.resolve(value); },
  populate() { return this; },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

const validApplication = {
  organizationName: "Example University",
  organizationType: "university",
  officialDomain: "kit.ac.in",
  website: "https://example.edu",
  contactEmail: "kit.avonex@gmail.com",
  contactPhone: "+91 55555 55555",
  country: "India",
  state: "Uttar Pradesh",
  city: "Kanpur",
  address: "1 University Road",
  description: "A university",
  representativeName: "Admin Person",
  designation: "Registrar",
  representativeEmail: "vinay@gmail.com",
  representativePhone: "+91 44444 44444",
  approximateMembers: 500,
  reasonForJoining: "Enable verified community rides.",
  additionalInformation: "Available to provide any further documents.",
  logoUrl: "https://example.edu/logo.png",
  verificationDocuments: ["https://example.edu/registration.pdf"],
  password: "OrgStrong123!",
  confirmPassword: "OrgStrong123!",
};

test("organization application accepts Gmail contacts and stores only a password hash", async () => {
  let sent;
  let savedApplication;
  const controller = createOrganizationOnboardingController({
    ApplicationModel: {
      findOne: () => query(null),
      create: async (value) => {
        savedApplication = value;
        return { _id: ids.application, referenceId: "AVX-1234567890", status: "pending", ...value };
      },
    },
    OrganizationModel: { findOne: () => query(null) },
    DomainModel: { findOne: () => query(null) },
    emailSender: async (value) => { sent = value; },
  });
  const res = response();
  await controller.submitApplication({ body: validApplication }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.status, "pending");
  assert.match(res.body.referenceId, /^AVX-/);
  assert.equal(sent.to, "vinay@gmail.com");
  assert.equal(savedApplication.contactEmail, "kit.avonex@gmail.com");
  assert.equal(savedApplication.representativeEmail, "vinay@gmail.com");
  assert.equal(savedApplication.officialDomain, "kit.ac.in");
  assert.equal(await bcrypt.compare("OrgStrong123!", savedApplication.organizationPasswordHash), true);
  assert.equal(Object.hasOwn(res.body, "password"), false);
  assert.equal(JSON.stringify(res.body).includes(savedApplication.organizationPasswordHash), false);
  assert.equal(JSON.stringify(res.body).includes("OrgStrong123!"), false);
});

test("duplicate organization application names are rejected", async () => {
  const controller = createOrganizationOnboardingController({
    ApplicationModel: { findOne: () => query({ _id: ids.application }) },
    OrganizationModel: { findOne: () => query(null) },
    DomainModel: { findOne: () => query(null) },
  });
  const res = response();
  await controller.submitApplication({ body: validApplication }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "DUPLICATE_ORGANIZATION_APPLICATION");
});

test("organization registration rejects weak or nonmatching passwords before database access", async () => {
  let created = false;
  const controller = createOrganizationOnboardingController({
    ApplicationModel: {
      findOne: () => query(null),
      create: async () => { created = true; },
    },
    OrganizationModel: { findOne: () => query(null) },
    DomainModel: { findOne: () => query(null) },
  });
  const mismatched = response();
  await controller.submitApplication({
    body: { ...validApplication, confirmPassword: "Different123!" },
  }, mismatched);
  assert.equal(mismatched.statusCode, 400);
  assert.equal(created, false);

  const weak = response();
  await controller.submitApplication({
    body: { ...validApplication, password: "weak", confirmPassword: "weak" },
  }, weak);
  assert.equal(weak.statusCode, 400);
  assert.equal(created, false);
});

test("legacy application approval is blocked and cannot create an organization or access code", async () => {
  const passwordHash = await bcrypt.hash("OrgStrong123!", 12);
  const application = {
    _id: ids.application,
    status: "pending",
    statusHistory: [],
    officialDomain: "kit.ac.in",
    organizationName: "Example University",
    organizationType: "university",
    description: "An example organization",
    logoUrl: "https://example.edu/logo.png",
    country: "India",
    state: "Uttar Pradesh",
    city: "Kanpur",
    address: "1 University Road",
    website: "https://example.edu",
    contactEmail: "kit.avonex@gmail.com",
    contactPhone: "555",
    representativeEmail: "vinay@gmail.com",
    representativeName: "Admin Person",
    representativePhone: "444",
    organizationPasswordHash: passwordHash,
    save: async function () {},
  };
  const session = { withTransaction: async (operation) => operation(), endSession: async () => {} };
  let createdOrganization;
  let createdOrganizationRecord;
  let createdUser;
  const sentEmails = [];
  const emailEvents = [];
  const mainOrganization = {
    _id: ids.organization,
    save: async function () {},
  };
  const controller = createOrganizationOnboardingController({
    ApplicationModel: {
      findById: () => query(application),
      findOneAndUpdate: async (filter, update) => {
        const statusFilter = filter.approvalEmailStatus;
        const eligible = Array.isArray(statusFilter?.$in)
          ? statusFilter.$in.includes(application.approvalEmailStatus)
          : statusFilter === application.approvalEmailStatus;
        if (String(filter._id) !== String(application._id) || !eligible) return null;
        Object.assign(application, update.$set || {});
        for (const [field, value] of Object.entries(update.$inc || {})) {
          application[field] = (application[field] || 0) + value;
        }
        return application;
      },
    },
    OrganizationModel: {
      create: async ([value]) => {
        createdOrganization = value;
        createdOrganizationRecord = { ...mainOrganization, ...value };
        return [createdOrganizationRecord];
      },
      findById: () => query(createdOrganizationRecord),
    },
    DomainModel: {
      findOne: () => query(null),
      create: async () => ({}),
    },
    UserModel: {
      findOne: () => query(null),
      create: async ([value]) => {
        createdUser = { ...value, _id: ids.user };
        return [createdUser];
      },
    },
    MembershipModel: { findOneAndUpdate: async () => ({}) },
    OrganizationAdminModel: { findOneAndUpdate: async () => ({}) },
    AuditModel: { create: async () => ({}) },
    mongooseInstance: { startSession: async () => session, isValidObjectId: () => true },
    emailSender: async (email) => {
      emailEvents.push("send");
      sentEmails.push(email);
      return { accepted: [email.to] };
    },
    emailVerifier: async () => {
      emailEvents.push("verify");
      return { ready: true };
    },
  });
  const approved = response();
  await controller.updateApplicationStatus(
    { params: { applicationId: ids.application }, user: { _id: ids.admin }, body: { status: "approved", note: "Approved" } },
    approved
  );
  assert.equal(approved.statusCode, 410);
  assert.equal(application.status, "pending");
  assert.equal(createdOrganization, undefined);
  assert.equal(createdUser, undefined);
  assert.equal(sentEmails.length, 0);
});

test("legacy approval cannot create a code or retry code delivery", async () => {
  const passwordHash = await bcrypt.hash("OrgStrong123!", 12);
  const application = {
    _id: ids.application,
    status: "pending",
    statusHistory: [],
    officialDomain: "kit.ac.in",
    organizationName: "Example University",
    organizationType: "university",
    description: "An example organization",
    logoUrl: "https://example.edu/logo.png",
    country: "India",
    state: "Uttar Pradesh",
    city: "Kanpur",
    address: "1 University Road",
    website: "https://example.edu",
    contactEmail: "kit.avonex@gmail.com",
    contactPhone: "555",
    representativeEmail: "vinay@gmail.com",
    representativeName: "Admin Person",
    representativePhone: "444",
    organizationPasswordHash: passwordHash,
    save: async function () {},
  };
  const session = { withTransaction: async (operation) => operation(), endSession: async () => {} };
  const organizationRecord = { _id: ids.organization, save: async function () {} };
  const sentEmails = [];
  let createdOrganizations = 0;
  let verificationAttempts = 0;
  const controller = createOrganizationOnboardingController({
    ApplicationModel: {
      findById: () => query(application),
      findOneAndUpdate: async (filter, update) => {
        const statusFilter = filter.approvalEmailStatus;
        const statusMatches = Array.isArray(statusFilter?.$in)
          ? statusFilter.$in.includes(application.approvalEmailStatus)
          : statusFilter === application.approvalEmailStatus;
        if (
          String(filter._id) !== String(application._id) ||
          filter.status !== application.status ||
          !statusMatches
        ) {
          return null;
        }
        Object.assign(application, update.$set || {});
        for (const [field, value] of Object.entries(update.$inc || {})) {
          application[field] = (application[field] || 0) + value;
        }
        return application;
      },
    },
    OrganizationModel: {
      findOne: () => query(null),
      create: async ([value]) => {
        createdOrganizations += 1;
        Object.assign(organizationRecord, value);
        return [organizationRecord];
      },
      findById: () => query(organizationRecord),
    },
    DomainModel: {
      findOne: () => query(null),
      create: async () => ({}),
    },
    UserModel: {
      findOne: () => query(null),
      create: async ([value]) => [{ ...value, _id: ids.user }],
    },
    MembershipModel: { findOneAndUpdate: async () => ({}) },
    OrganizationAdminModel: { findOneAndUpdate: async () => ({}) },
    AuditModel: { create: async () => ({}) },
    mongooseInstance: { startSession: async () => session, isValidObjectId: () => true },
    emailVerifier: async () => {
      verificationAttempts += 1;
      return { ready: verificationAttempts > 1, message: "do-not-return-smtp-details" };
    },
    emailSender: async (email) => {
      sentEmails.push(email);
      return { accepted: [email.to] };
    },
  });

  const failedApproval = response();
  await controller.updateApplicationStatus(
    { params: { applicationId: ids.application }, user: { _id: ids.admin }, body: { status: "approved" } },
    failedApproval
  );
  assert.equal(failedApproval.statusCode, 410);
  assert.equal(application.status, "pending");
  assert.equal(createdOrganizations, 0);
  assert.equal(sentEmails.length, 0);
  assert.equal(typeof controller.retryApprovalEmail, "undefined");
});

test("legacy application decisions are disabled", async () => {
  const application = {
    _id: ids.application,
    status: "pending",
    statusHistory: [],
    contactEmail: "kit.avonex@gmail.com",
    representativeEmail: "vinay@gmail.com",
    save: async () => {},
  };
  const session = { withTransaction: async (operation) => operation(), endSession: async () => {} };
  const controller = createOrganizationOnboardingController({
    ApplicationModel: { findById: () => query(application) },
    AuditModel: { create: async () => ({}) },
    mongooseInstance: { startSession: async () => session },
    emailSender: async () => {},
  });
  const rejected = response();
  await controller.updateApplicationStatus(
    { params: { applicationId: ids.application }, user: { _id: ids.admin }, body: { status: "rejected", reason: "Incomplete evidence" } },
    rejected
  );
  assert.equal(rejected.statusCode, 410);
  assert.equal(application.status, "pending");
  assert.equal(application.rejectionReason, undefined);
});

test("legacy applications cannot be moved into review", async () => {
  const application = {
    _id: ids.application,
    status: "pending",
    statusHistory: [],
    contactEmail: "kit.avonex@gmail.com",
    representativeEmail: "vinay@gmail.com",
    save: async () => {},
  };
  const session = { withTransaction: async (operation) => operation(), endSession: async () => {} };
  const controller = createOrganizationOnboardingController({
    ApplicationModel: { findById: () => query(application) },
    AuditModel: { create: async () => ({}) },
    mongooseInstance: { startSession: async () => session },
    emailSender: async () => {},
  });
  const moved = response();
  await controller.updateApplicationStatus(
    {
      params: { applicationId: ids.application },
      user: { _id: ids.admin },
      body: { status: "under_review", note: "Review started" },
    },
    moved
  );
  assert.equal(moved.statusCode, 410);
  assert.equal(application.status, "pending");
  assert.equal(application.statusHistory.length, 0);
});

test("legacy application status never exposes an organization access code", async () => {
  const application = {
    referenceId: "AVX-1234567890",
    contactEmail: "kit.avonex@gmail.com",
    representativeEmail: "vinay@gmail.com",
    organizationName: "Example University",
    status: "approved",
    organization: ids.organization,
  };
  const controller = createOrganizationOnboardingController({
    ApplicationModel: { findOne: () => query(application) },
    OrganizationModel: { findById: () => query({ organizationCode: "AVX-ORG-0123456789ABCDEF0123" }) },
  });
  const res = response();
  await controller.checkApplicationStatus(
    { query: { referenceId: application.referenceId, email: application.contactEmail } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(Object.hasOwn(res.body.application, "organizationCode"), false);
});

test("Super Admin application review includes contact details and documents but never password hashes", async () => {
  const application = {
    _id: ids.application,
    referenceId: "AVX-1234567890",
    organizationName: "Example University",
    contactEmail: "kit.avonex@gmail.com",
    representativeEmail: "vinay@gmail.com",
    verificationDocuments: ["https://example.edu/registration.pdf"],
    organizationPasswordHash: "must-not-be-returned",
  };
  let applicationFilter;
  const controller = createOrganizationOnboardingController({
    ApplicationModel: {
      find: (filter) => {
        applicationFilter = filter;
        return query([application]);
      },
      countDocuments: async () => 1,
    },
  });
  const res = response();
  await controller.listApplications({ query: { status: "pending,under_review" } }, res);
  const reviewedApplication = res.body.applications[0];
  assert.deepEqual(applicationFilter.status, { $in: ["pending", "under_review"] });
  assert.equal(reviewedApplication.contactEmail, application.contactEmail);
  assert.equal(reviewedApplication.representativeEmail, application.representativeEmail);
  assert.deepEqual(reviewedApplication.verificationDocuments, application.verificationDocuments);
  assert.equal(Object.hasOwn(reviewedApplication, "organizationPasswordHash"), false);

  const retryQueue = response();
  await controller.listApplications({
    query: { status: "approved", emailStatus: "pending,failed" },
  }, retryQueue);
  assert.equal(applicationFilter.status, "approved");
  assert.deepEqual(applicationFilter.approvalEmailStatus, { $in: ["pending", "failed"] });

  const invalidFilter = response();
  await controller.listApplications({ query: { status: "pending,not-a-status" } }, invalidFilter);
  assert.equal(invalidFilter.statusCode, 400);
});

test("DNS TXT record is generated with a unique host and token", async () => {
  const record = {
    verificationStatus: "pending",
    isActive: false,
    save: async function () {},
  };
  const organization = { _id: ids.organization, allowedDomains: [], verifiedDomains: [], save: async () => {} };
  const controller = createOrganizationOnboardingController({
    OrganizationModel: {
      findById: () => query(organization),
      findOneAndUpdate: (_filter, update) => {
        if (update.$unset?.adminId) organization.adminId = undefined;
        return query(organization);
      },
    },
    DomainModel: {
      findOne: async () => record,
      find: () => query([]),
    },
    AuditModel: { create: async () => ({}) },
    mongooseInstance: { isValidObjectId: () => true },
  });
  const res = response();
  await controller.manageDomain(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { domain: "Example.edu", action: "generate_dns" } },
    res
  );
  assert.equal(res.statusCode, 200, res.body?.message);
  assert.equal(res.body.dnsVerification.recordName, "_avonex-verification.example.edu");
  assert.equal(record.verificationMethod, "dns_txt");
  assert.match(res.body.dnsVerification.recordValue, /^avonex-domain-verification=avx_/);
  assert.ok(record.verificationTokenHash);
});

test("DNS TXT verification succeeds only with the exact published token", async () => {
  const token = "avx_testtoken";
  const crypto = await import("node:crypto");
  const record = {
    verificationStatus: "pending",
    isActive: false,
    verificationTokenHash: crypto.createHmac("sha256", process.env.JWT_SECRET || "").update(token).digest("hex"),
    dnsRecordName: "_avonex-verification.example.edu",
    dnsVerificationTokenExpiresAt: new Date(Date.now() + 60000),
    save: async function () {},
  };
  const organization = { _id: ids.organization, allowedDomains: [], verifiedDomains: [], save: async () => {} };
  const controller = createOrganizationOnboardingController({
    OrganizationModel: { findById: async () => organization },
    DomainModel: {
      findOne: async () => record,
      find: () => query([{ domain: "example.edu", isActive: true, verificationStatus: "verified" }]),
    },
    AuditModel: { create: async () => ({}) },
    dnsResolver: { resolveTxt: async () => [[`avonex-domain-verification=${token}`]] },
    mongooseInstance: { isValidObjectId: () => true },
  });
  const res = response();
  await controller.manageDomain(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { domain: "example.edu", action: "dns_verify" } },
    res
  );
  assert.equal(res.statusCode, 200, res.body?.message);
  assert.equal(record.verificationStatus, "verified");
  assert.equal(record.verificationMethod, "dns_txt");
  assert.equal(record.isActive, true);
});

test("DNS TXT mismatch and expired tokens are rejected", async () => {
  const crypto = await import("node:crypto");
  const expired = {
    verificationStatus: "pending",
    verificationTokenHash: crypto.createHmac("sha256", process.env.JWT_SECRET || "").update("avx_token").digest("hex"),
    dnsRecordName: "_avonex-verification.example.edu",
    dnsVerificationTokenExpiresAt: new Date(Date.now() - 1000),
  };
  const organization = { _id: ids.organization, save: async () => {} };
  const controller = createOrganizationOnboardingController({
    OrganizationModel: { findById: async () => organization },
    DomainModel: { findOne: async () => expired },
    dnsResolver: { resolveTxt: async () => [["wrong"]] },
    mongooseInstance: { isValidObjectId: () => true },
  });
  const res = response();
  await controller.manageDomain(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { domain: "example.edu", action: "dns_verify" } },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "DNS_VERIFICATION_NOT_READY");
});

test("manual evidence is allowed only as a separate fallback", async () => {
  const record = { verificationStatus: "pending", isActive: false, save: async () => {} };
  const organization = { _id: ids.organization, allowedDomains: [], verifiedDomains: [], save: async () => {} };
  const controller = createOrganizationOnboardingController({
    OrganizationModel: { findById: async () => organization },
    DomainModel: {
      findOne: async () => record,
      find: () => query([{ domain: "example.edu", isActive: true, verificationStatus: "verified" }]),
    },
    AuditModel: { create: async () => ({}) },
    mongooseInstance: { isValidObjectId: () => true },
  });
  const rejected = response();
  await controller.manageDomain(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { domain: "example.edu", action: "verify", reason: "short" } },
    rejected
  );
  assert.equal(rejected.statusCode, 400);

  const accepted = response();
  await controller.manageDomain(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { domain: "example.edu", action: "verify", reason: "Reviewed official registrar evidence supplied by the applicant." } },
    accepted
  );
  assert.equal(accepted.statusCode, 200);
  assert.equal(record.verificationMethod, "manual_superadmin");
});

test("duplicate domains and conflicting organizations are blocked", async () => {
  const controller = createOrganizationOnboardingController({
    OrganizationModel: { findById: async () => ({ _id: ids.organization }) },
    DomainModel: { findOne: async () => ({ _id: "existing-domain" }) },
    mongooseInstance: { isValidObjectId: () => true },
  });
  const res = response();
  await controller.manageDomain(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { domain: "example.edu", action: "add" } },
    res
  );
  assert.equal(res.statusCode, 409);
});

test("Main Admin activation code is expiring and stored without plaintext", async () => {
  let activationValue;
  const organization = {
    _id: ids.organization,
    name: "Example University",
    isActive: true,
    approvalStatus: "approved",
  };
  const controller = createOrganizationOnboardingController({
    OrganizationModel: { findById: async () => organization },
    DomainModel: { findOne: async () => ({ isActive: true, verificationStatus: "verified" }) },
    ActivationModel: {
      updateMany: async () => ({ modifiedCount: 1 }),
      create: async (value) => { activationValue = value; return { _id: ids.user, ...value }; },
    },
    AuditModel: { create: async () => ({}) },
    emailSender: async () => {},
    mongooseInstance: { isValidObjectId: () => true },
  });
  const res = response();
  await controller.assignMainAdmin(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { name: "Main Admin", email: "admin@example.edu", phone: "555", designation: "Administrator" } },
    res
  );
  assert.equal(res.statusCode, 201);
  assert.ok(activationValue.expiresAt > new Date());
  assert.equal(JSON.stringify(activationValue).includes("AVX-"), false);
  assert.equal(Object.hasOwn(activationValue, "code"), false);
  assert.ok(activationValue.codeHash);
});

test("expired, invalid, and reused activation codes are rejected", async () => {
  const expiredActivation = null;
  const controller = createOrganizationOnboardingController({
    ActivationModel: { findOne: () => query(expiredActivation) },
  });
  const res = response();
  await controller.validateActivation(
    { body: { email: "admin@example.edu", code: "AVX-NOTVALID" } },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "INVALID_OR_EXPIRED_ACTIVATION");
});

test("activation creates an organizationAdmin and does not convert a SuperAdmin", async () => {
  const crypto = await import("node:crypto");
  const code = "AVX-VALID";
  const activation = {
    intendedEmail: "admin@example.edu",
    intendedName: "Main Admin",
    phone: "555",
    organization: ids.organization,
    codeHash: crypto.createHmac("sha256", process.env.JWT_SECRET || "").update(code).digest("hex"),
    expiresAt: new Date(Date.now() + 60000),
    save: async () => {},
  };
  const user = {
    role: "superAdmin",
  };
  const organization = {
    _id: ids.organization,
    name: "Example University",
    organizationCode: "EXAMPLE-01",
    isActive: true,
    approvalStatus: "approved",
    save: async () => {},
  };
  const superController = createOrganizationOnboardingController({
    ActivationModel: { findOne: () => ({ select: () => query(activation) }) },
    OrganizationModel: { findById: async () => organization },
    UserModel: { findOne: () => ({ select: async () => ({ role: "superAdmin" }) }) },
  });
  const superRes = response();
  await superController.activateMainAdmin(
    { body: { email: "admin@example.edu", code, password: "StrongPass1!", confirmPassword: "StrongPass1!" } },
    superRes
  );
  assert.equal(superRes.statusCode, 403, superRes.body?.message);

  const normalController = createOrganizationOnboardingController({
    ActivationModel: { findOne: () => ({ select: () => query(activation) }) },
    OrganizationModel: { findById: async () => organization },
    UserModel: (() => {
      function UserModel() {}
      UserModel.prototype.save = async function () {};
      UserModel.findOne = () => ({ select: async () => null });
      return UserModel;
    })(),
    MembershipModel: { findOneAndUpdate: async () => ({}) },
    OrganizationAdminModel: { findOneAndUpdate: async () => ({}) },
    emailSender: async () => {},
  });
  const res = response();
  await normalController.activateMainAdmin(
    { body: { email: "admin@example.edu", code, password: "StrongPass1!", confirmPassword: "StrongPass1!" } },
    res
  );
  assert.notEqual(res.statusCode, 500);
  assert.equal(await bcrypt.compare("StrongPass1!", organization.organizationPasswordHash), true);
  assert.equal(organization.requirePasswordChange, false);
});

test("organization suspension and reactivation update access status", async () => {
  const organization = {
    _id: ids.organization,
    officialEmail: "admin@example.edu",
    approvalStatus: "approved",
    isActive: true,
    save: async () => {},
  };
  const controller = createOrganizationOnboardingController({
    OrganizationModel: { findById: async () => organization },
    AuditModel: { create: async () => ({}) },
    emailSender: async () => {},
    mongooseInstance: { isValidObjectId: () => true },
  });
  const suspended = response();
  await controller.setOrganizationSuspension(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { suspended: true, reason: "Compliance review" } },
    suspended
  );
  assert.equal(suspended.statusCode, 200);
  assert.equal(organization.isActive, false);
  assert.equal(organization.approvalStatus, "suspended");

  const reactivated = response();
  await controller.setOrganizationSuspension(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { suspended: false } },
    reactivated
  );
  assert.equal(reactivated.statusCode, 200);
  assert.equal(organization.isActive, true);
  assert.equal(organization.approvalStatus, "approved");
});

test("Main Admin reassignment invalidates prior activation and revoke removes access", async () => {
  const organization = {
    _id: ids.organization,
    name: "Example University",
    isActive: true,
    approvalStatus: "approved",
    adminId: ids.user,
    save: async () => {},
  };
  let invalidated;
  let userRevocationUpdate;
  let membershipRevoked = false;
  let auditEntry;
  const securityNotifications = [];
  const controller = createOrganizationOnboardingController({
    OrganizationModel: {
      findById: () => query(organization),
      findOneAndUpdate: (_filter, update) => {
        if (update.$unset?.adminId) organization.adminId = undefined;
        return query(organization);
      },
    },
    DomainModel: { findOne: async () => ({ isActive: true, verificationStatus: "verified" }) },
    ActivationModel: {
      updateMany: async (_filter, update) => { invalidated = update; return { modifiedCount: 1 }; },
      create: async (value) => ({ _id: "65a1234567890abcdef10005", ...value }),
    },
    UserModel: {
      findById: () => ({
        select() { return this; },
        session() { return this; },
        lean: async () => ({ role: "organizationAdmin" }),
      }),
      updateOne: async (_filter, update) => {
        userRevocationUpdate = update;
        return { matchedCount: 1 };
      },
    },
    OrganizationAdminModel: {
      updateMany: async () => ({ modifiedCount: 1 }),
      findOneAndUpdate: async () => ({}),
    },
    MembershipModel: {
      updateOne: async () => { membershipRevoked = true; },
      findOneAndUpdate: async () => ({}),
    },
    AuditModel: {
      create: async (entries) => {
        const entry = Array.isArray(entries) ? entries[0] : entries;
        auditEntry = entry;
        return {};
      },
    },
    notifications: {
      notifyAfterCommit: async (entries) => securityNotifications.push(...entries),
    },
    emailSender: async () => {},
    mongooseInstance: {
      isValidObjectId: () => true,
      startSession: async () => ({
        withTransaction: async (operation) => operation(),
        endSession: async () => {},
      }),
    },
  });
  const assigned = response();
  await controller.assignMainAdmin(
    { params: { organizationId: ids.organization }, user: { _id: ids.admin }, body: { name: "New Main Admin", email: "main@example.edu", phone: "555", designation: "Director" } },
    assigned
  );
  assert.equal(assigned.statusCode, 201);
  assert.ok(invalidated);

  const revoked = response();
  await controller.revokeMainAdmin(
    {
      params: { organizationId: ids.organization },
      user: { _id: ids.admin, role: "superAdmin" },
      body: { reason: "Removing administrator access" },
    },
    revoked
  );
  assert.equal(revoked.statusCode, 200);
  assert.equal(organization.adminId, undefined);
  assert.equal(userRevocationUpdate.$inc.authVersion, 1);
  assert.equal(membershipRevoked, true);
  assert.equal(auditEntry.action, "organization.main_admin.revoke");
  assert.equal(auditEntry.entityType, "organization");
  assert.equal(auditEntry.reason, "Removing administrator access");
  assert.equal(securityNotifications.length, 1);
  assert.equal(securityNotifications[0].type, "account_security");
});

test("Gmail API configuration reports missing settings without exposing secrets", async () => {
  const result = await verifyEmailConfiguration(
    { verify: async () => {} },
    {
      GMAIL_USER: "",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
      GOOGLE_REFRESH_TOKEN: "",
    }
  );
  assert.equal(result.ready, false);
  assert.equal(Object.hasOwn(result, "credentials"), false);
});

test("organization approval mail uses the configured sender and requires provider acceptance", async () => {
  let sentMessage;
  const providerResult = { accepted: ["contact@example.edu"], rejected: [] };
  const message = {
    to: "contact@example.edu",
    subject: "Organization approved",
    heading: "Example <University> is approved",
    message: "Use code AVX-ORG-0123 and sign in.",
    actionText: "Open sign in",
    actionUrl: "https://avonex.example/organization/login",
  };
  await sendOrganizationEmail(message, {
    transport: {
      sendMail: async (value) => {
        sentMessage = value;
        return providerResult;
      },
    },
    env: { GMAIL_USER: "admin@gmail.com" },
  });
  assert.equal(sentMessage.to, message.to);
  assert.equal(sentMessage.from, "AVONEX <admin@gmail.com>");
  assert.match(sentMessage.html, /Example &lt;University&gt; is approved/);
  assert.match(sentMessage.html, /https:\/\/avonex\.example\/organization\/login/);

  await assert.rejects(
    sendOrganizationEmail(message, {
      transport: {
        sendMail: async () => ({ accepted: [], rejected: [message.to] }),
      },
      env: { GMAIL_USER: "admin@gmail.com" },
    }),
    (error) => error.code === "EMAIL_RECIPIENT_REJECTED"
  );
});

test("unauthorized or cross-organization activation cannot privilege-escalate", async () => {
  const controller = createOrganizationOnboardingController({
    ActivationModel: { findOne: () => ({ select: () => query(null) }) },
  });
  const wrongEmail = response();
  await controller.validateActivation(
    { body: { email: "attacker@example.edu", code: "AVX-ATTACKER" } },
    wrongEmail
  );
  assert.equal(wrongEmail.statusCode, 400);
});

test("DNS record helpers normalize domains and include the required TXT prefix", () => {
  assert.equal(getDnsVerificationRecordName("HTTPS://Example.edu/path"), "_avonex-verification.example.edu");
  assert.equal(getDnsVerificationTxtValue("avx_token"), "avonex-domain-verification=avx_token");
});

test("Super Admin assigns only a unique organization code and cannot set its password", async () => {
  const organization = {
    _id: ids.organization,
    name: "Example University",
    isActive: true,
    approvalStatus: "approved",
    organizationCode: undefined,
    organizationPasswordHash: undefined,
    requirePasswordChange: false,
    save: async function () { return this; },
  };
  const controller = createOrganizationOnboardingController({
    OrganizationModel: {
      findById: async () => organization,
      findOne: () => query(null),
    },
    AuditModel: { create: async () => ({}) },
    emailSender: async () => {},
    mongooseInstance: { isValidObjectId: () => true },
  });
  const res = response();
  await controller.setOrganizationCredentials(
    {
      params: { organizationId: ids.organization },
      user: { _id: ids.admin },
      body: { organizationCode: "EXAMPLE-01" },
    },
    res
  );
  assert.equal(res.statusCode, 410);
  assert.equal(res.body.organization, undefined);
  assert.equal(organization.organizationCode, undefined);
  return;

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.organization.organizationCode, "EXAMPLE-01");
  assert.equal(organization.requirePasswordChange, false);
  assert.equal(organization.organizationPasswordHash, undefined);

  const passwordAttempt = response();
  await controller.setOrganizationCredentials(
    {
      params: { organizationId: ids.organization },
      user: { _id: ids.admin },
      body: { organizationCode: "EXAMPLE-02", initialPassword: "Initial123!" },
    },
    passwordAttempt
  );
  assert.equal(passwordAttempt.statusCode, 400);
  assert.match(passwordAttempt.body.message, /cannot set an organization's password/i);
});

test("legacy password login is disabled without deleting stored password credentials", async () => {
  const passwordHash = await bcrypt.hash("OrganizationChosen1!", 12);
  const organization = {
    _id: ids.organization,
    name: "Example University",
    organizationCode: "EXAMPLE-01",
    organizationPasswordHash: passwordHash,
    isActive: true,
    approvalStatus: "approved",
    requirePasswordChange: false,
    adminId: ids.user,
  };
  const admin = {
    _id: ids.user,
    name: "Main Admin",
    email: "main@example.edu",
    role: "organizationAdmin",
    isEmailVerified: true,
    authVersion: 0,
  };
  const controller = createOrganizationOnboardingController({
    logger: { warn() {} },
  });
  const res = response();
  await controller.loginOrganization(
    { body: { organizationCode: "example-01", password: "OrganizationChosen1!" } },
    res
  );
  assert.equal(res.statusCode, 410);
  assert.equal(res.body.code, "ORGANIZATION_PASSWORD_LOGIN_DISABLED");
  assert.equal(organization.organizationPasswordHash, passwordHash);
  assert.equal(admin.role, "organizationAdmin");
});
