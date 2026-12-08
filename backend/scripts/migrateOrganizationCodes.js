import "dotenv/config";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import Organization from "../src/models/Organization.js";
import { hashOrganizationCode } from "../src/services/organizationCode.service.js";

export const migrateLegacyOrganizationCodes = async ({
  OrganizationModel = Organization,
  apply = false,
  secret = process.env.ORGANIZATION_CODE_HASH_SECRET || process.env.JWT_SECRET,
  logger = console,
} = {}) => {
  if (!secret) throw new Error("JWT_SECRET or ORGANIZATION_CODE_HASH_SECRET is required");
  const legacyOrganizations = await OrganizationModel.find({
    organizationCode: { $type: "string", $ne: "" },
    legacyOrganizationCodeHash: { $exists: false },
  })
    .select("_id organizationCode")
    .lean();

  if (!apply) {
    logger.log(`Dry run: ${legacyOrganizations.length} organization code record(s) require hashing.`);
    logger.log("No data was changed. Re-run with --apply only after taking a verified database backup.");
    return { scanned: legacyOrganizations.length, migrated: 0, dryRun: true };
  }

  let migrated = 0;
  for (const organization of legacyOrganizations) {
    const result = await OrganizationModel.updateOne(
      {
        _id: organization._id,
        organizationCode: organization.organizationCode,
        legacyOrganizationCodeHash: { $exists: false },
      },
      {
        $set: {
          legacyOrganizationCodeHash: hashOrganizationCode(
            organization.organizationCode,
            secret
          ),
          organizationCodeAccessEnabled: false,
        },
        $unset: { organizationCode: "" },
      }
    );
    migrated += result.modifiedCount ?? result.nModified ?? 0;
  }

  logger.log(`Hashed ${migrated} legacy organization code record(s).`);
  logger.log("Legacy organizations must complete Platform Owner verified-email code reissue before OTP login.");
  return { scanned: legacyOrganizations.length, migrated, dryRun: false };
};

const run = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI must be configured before migrating organization codes");
  }
  const apply = process.argv.includes("--apply");
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
  try {
    await migrateLegacyOrganizationCodes({ apply });
  } finally {
    await mongoose.disconnect();
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    console.error("Organization code migration failed:", error.message);
    process.exitCode = 1;
  });
}
