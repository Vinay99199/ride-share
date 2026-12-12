import "dotenv/config";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import Organization from "../src/models/Organization.js";
import OrganizationAdmin from "../src/models/OrganizationAdmin.js";
import User from "../src/models/User.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const failedPredicates = () => [
  "official_email_matches_login",
  "official_email_verified",
  "approval_status_approved",
  "organization_active",
  "organization_code_hash_present",
  "pending_organization_code_hash_absent",
  "organization_code_access_enabled",
  "admin_id_references_user",
  "main_admin_role",
  "main_admin_organization_matches",
  "main_admin_active",
  "active_main_admin_assignment",
].map((name) => ({ name, passed: false }));

export const inspectOrganizationLogin = async ({
  organizationId,
  loginEmail,
  OrganizationModel = Organization,
  UserModel = User,
  OrganizationAdminModel = OrganizationAdmin,
  mongooseInstance = mongoose,
}) => {
  const organizationObjectId = new mongooseInstance.Types.ObjectId(organizationId);
  const normalizedLoginEmail = loginEmail.trim().toLowerCase();
  const organization = await OrganizationModel.findById(organizationObjectId)
    .select(
      "-_id officialEmail officialEmailVerifiedAt approvalStatus isActive " +
      "organizationCodeAccessEnabled adminId"
    )
    .lean();

  if (!organization) return failedPredicates();

  const [codeHashRecord, pendingCodeHashRecord] = await Promise.all([
    OrganizationModel.exists({
      _id: organizationObjectId,
      organizationCodeHash: { $exists: true, $type: "string", $ne: "" },
    }),
    OrganizationModel.exists({
      _id: organizationObjectId,
      pendingOrganizationCodeHash: { $exists: true },
    }),
  ]);
  const validAdminId = mongooseInstance.isValidObjectId(organization.adminId);
  const adminUser = validAdminId
    ? await UserModel.findById(organization.adminId)
        .select("-_id role organization isActive")
        .lean()
    : null;
  const activeMainAssignment = validAdminId
    ? await OrganizationAdminModel.exists({
        user: organization.adminId,
        organization: organizationObjectId,
        type: "main",
        status: "active",
      })
    : null;

  return [
    {
      name: "official_email_matches_login",
      passed: typeof organization.officialEmail === "string" &&
        organization.officialEmail.trim().toLowerCase() === normalizedLoginEmail,
    },
    {
      name: "official_email_verified",
      passed: organization.officialEmailVerifiedAt instanceof Date &&
        !Number.isNaN(organization.officialEmailVerifiedAt.getTime()),
    },
    {
      name: "approval_status_approved",
      passed: organization.approvalStatus === "approved",
    },
    {
      name: "organization_active",
      passed: organization.isActive !== false,
    },
    {
      name: "organization_code_hash_present",
      passed: Boolean(codeHashRecord),
    },
    {
      name: "pending_organization_code_hash_absent",
      passed: !pendingCodeHashRecord,
    },
    {
      name: "organization_code_access_enabled",
      passed: organization.organizationCodeAccessEnabled === true,
    },
    {
      name: "admin_id_references_user",
      passed: Boolean(adminUser),
    },
    {
      name: "main_admin_role",
      passed: adminUser?.role === "organizationAdmin",
    },
    {
      name: "main_admin_organization_matches",
      passed: Boolean(adminUser?.organization) &&
        String(adminUser.organization) === String(organizationObjectId),
    },
    {
      name: "main_admin_active",
      passed: Boolean(adminUser) && adminUser.isActive !== false,
    },
    {
      name: "active_main_admin_assignment",
      passed: Boolean(activeMainAssignment),
    },
  ];
};

const runDiagnostic = async () => {
  const mongoUri = process.env.MONGO_URI_READ_ONLY;
  const organizationId = process.env.ORG_DIAGNOSTIC_ORGANIZATION_ID;
  const loginEmail = process.env.ORG_DIAGNOSTIC_LOGIN_EMAIL;
  if (
    !mongoUri ||
    !mongoose.isValidObjectId(organizationId) ||
    typeof loginEmail !== "string" ||
    !emailPattern.test(loginEmail.trim())
  ) {
    process.stdout.write("FAIL diagnostic_configuration\n");
    process.exitCode = 2;
    return;
  }

  let predicates;
  let executionFailed = false;
  try {
    await mongoose.connect(mongoUri, {
      autoCreate: false,
      autoIndex: false,
      readPreference: "primary",
    });
    predicates = await inspectOrganizationLogin({
      organizationId,
      loginEmail,
    });
  } catch {
    executionFailed = true;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      try {
        await mongoose.disconnect();
      } catch {
        executionFailed = true;
      }
    }
  }

  if (executionFailed || !predicates) {
    process.stdout.write("FAIL diagnostic_execution\n");
    process.exitCode = 2;
    return;
  }

  for (const predicate of predicates) {
    process.stdout.write(`${predicate.passed ? "PASS" : "FAIL"} ${predicate.name}\n`);
  }
  process.exitCode = predicates.some(({ passed }) => !passed) ? 1 : 0;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runDiagnostic();
}
