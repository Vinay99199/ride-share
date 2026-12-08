import "dotenv/config";
import mongoose from "mongoose";
import { isIP } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

class ResetSafetyError extends Error {}

const expectedDatabaseName = "avonex";
const testUsers = [
  { id: "6ae3a1442fa964f59c45329f", role: "superAdmin" },
  { id: "6b086211969056ec3dd16918", role: "passenger" },
  { id: "6b09430066fb1092a81f006d", role: "passenger" },
];
const testUserIds = testUsers.map(({ id }) => new mongoose.Types.ObjectId(id));
const oldSuperAdminId = testUserIds[0];
const refreshSessionIds = [
  "6b1417db08feb0c7bd503f65",
  "6b1423cf39f146f393e7f6c0",
  "6b14275d39f146f393e7f6c5",
  "6b143ef639f146f393e7f6c6",
  "6b1442d539f146f393e7f6c7",
  "6b1448c0975a3c6b27383742",
  "6b144d72975a3c6b27383744",
  "6b144dab975a3c6b27383745",
  "6b14516b975a3c6b27383749",
  "6b1464cd975a3c6b2738374a",
].map((id) => new mongoose.Types.ObjectId(id));
const auditLogIds = [
  "6b13f28ee0827a4076bb1db3",
  "6b1448ea975a3c6b27383743",
].map((id) => new mongoose.Types.ObjectId(id));
const preservedApplicationId = new mongoose.Types.ObjectId(
  "6b1448ae975a3c6b27383741"
);
const emptyCollectionNames = [
  "bookings",
  "driverapplications",
  "livelocations",
  "notifications",
  "organizationactivationtokens",
  "organizationadmins",
  "organizationdomains",
  "organizationmemberships",
  "organizations",
  "ratings",
  "reports",
  "revokedtokens",
  "rides",
  "subadmininvitations",
  "vehicles",
];
const expectedCounts = {
  users: testUsers.length,
  refreshsessions: refreshSessionIds.length,
  adminauditlogs: auditLogIds.length,
  organizationapplications: 1,
  ...Object.fromEntries(emptyCollectionNames.map((name) => [name, 0])),
};

export function resolveResetMode(env = process.env) {
  if (env.RESET_TEST_DATA && env.RESET_TEST_DATA !== "RESET_TEST_DATA") {
    throw new ResetSafetyError("RESET_TEST_DATA must be exactly RESET_TEST_DATA.");
  }
  return env.RESET_TEST_DATA === "RESET_TEST_DATA" ? "execute" : "dry-run";
}

export function assertSafeResetTarget({ env, databaseName, isRemote }) {
  const mode = resolveResetMode(env);
  if (String(env.NODE_ENV || "").toLowerCase() === "production") {
    throw new ResetSafetyError("Reset is blocked when NODE_ENV is production.");
  }
  if (env.RESET_EXPECTED_DB_NAME !== expectedDatabaseName) {
    throw new ResetSafetyError("Set RESET_EXPECTED_DB_NAME to the reviewed database name, avonex.");
  }
  if (databaseName !== expectedDatabaseName || /(^|[-_])prod(uction)?($|[-_])/i.test(databaseName)) {
    throw new ResetSafetyError("Connected database does not match the reviewed non-production target.");
  }
  if (isRemote && env.RESET_REMOTE_DATABASE_ACK !== "I_CONFIRMED_NON_PRODUCTION") {
    throw new ResetSafetyError("Remote database requires RESET_REMOTE_DATABASE_ACK=I_CONFIRMED_NON_PRODUCTION.");
  }
  if (
    mode === "execute" &&
    !String(env.RESET_BACKUP_REFERENCE || "").trim() &&
    env.RESET_NO_BACKUP_ACK !== "I_ACCEPT_NO_BACKUP"
  ) {
    throw new ResetSafetyError("Without a backup reference, set RESET_NO_BACKUP_ACK=I_ACCEPT_NO_BACKUP.");
  }
  return mode;
}

export function classifyBootstrapClaim(claims) {
  if (claims.length === 0) return null;
  if (
    claims.length !== 1 ||
    claims[0]._id !== "super-admin" ||
    String(claims[0].owner) !== String(oldSuperAdminId)
  ) {
    throw new ResetSafetyError(
      "A bootstrap claim exists but is not confirmed as belonging to the reviewed test Super Admin; no changes were made."
    );
  }
  return { id: claims[0]._id, owner: String(claims[0].owner) };
}

function assertExactIds(actualIds, expectedIds, label) {
  const actual = actualIds.map(String).sort();
  const expected = expectedIds.map(String).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new ResetSafetyError(`${label} no longer matches the reviewed inventory; no changes were made.`);
  }
}

function assertSameIds(actualIds, expectedIds, label) {
  assertExactIds(actualIds, expectedIds, label);
}

async function countDocuments(db, collectionName, filter = {}, session) {
  return db.collection(collectionName).countDocuments(
    filter,
    session ? { session } : undefined
  );
}

async function readIndexSignatures(db) {
  const collections = await db.listCollections({}, { nameOnly: false }).toArray();
  const signatures = {};
  for (const { name, type } of collections.filter((entry) => entry.type === "collection")) {
    const indexes = await db.collection(name).listIndexes().toArray();
    signatures[name] = indexes
      .map((index) =>
        JSON.stringify({
          name: index.name,
          key: index.key,
          unique: index.unique || false,
          sparse: index.sparse || false,
          expireAfterSeconds: index.expireAfterSeconds,
          partialFilterExpression: index.partialFilterExpression,
        })
      )
      .sort();
  }
  return signatures;
}

function indexCount(signatures) {
  return Object.values(signatures).reduce((total, indexes) => total + indexes.length, 0);
}

async function inspectReviewedRecords(db, session) {
  const counts = {};
  for (const [collectionName, expected] of Object.entries(expectedCounts)) {
    const count = await countDocuments(db, collectionName, {}, session);
    if (count !== expected) {
      throw new ResetSafetyError(
        `Unexpected ${collectionName} record count (${count}; expected ${expected}); no changes were made. Re-inspect the database before resetting.`
      );
    }
    counts[collectionName] = count;
  }

  const bootstrapClaims = await db
    .collection("platform_bootstrap")
    .find({}, { session, projection: { _id: 1, owner: 1 } })
    .toArray();
  const bootstrapClaim = classifyBootstrapClaim(bootstrapClaims);
  counts.platform_bootstrap = bootstrapClaims.length;

  const users = await db
    .collection("users")
    .find({ _id: { $in: testUserIds } }, { session, projection: { role: 1 } })
    .toArray();
  assertSameIds(users.map((user) => user._id), testUserIds, "Test user IDs");
  for (const expected of testUsers) {
    const user = users.find((entry) => String(entry._id) === expected.id);
    if (!user || user.role !== expected.role) {
      throw new ResetSafetyError("A reviewed test account is missing or has a different role; no changes were made.");
    }
  }

  const superAdmins = await db
    .collection("users")
    .find({ role: "superAdmin" }, { session, projection: { _id: 1 } })
    .toArray();
  assertSameIds(superAdmins.map((user) => user._id), [oldSuperAdminId], "Super Admin IDs");

  const sessions = await db
    .collection("refreshsessions")
    .find({ _id: { $in: refreshSessionIds } }, { session, projection: { user: 1 } })
    .toArray();
  assertSameIds(sessions.map((entry) => entry._id), refreshSessionIds, "Refresh session IDs");
  if (sessions.some((entry) => String(entry.user) !== String(oldSuperAdminId))) {
    throw new ResetSafetyError("A reviewed refresh session belongs to an unexpected account; no changes were made.");
  }

  const auditLogs = await db
    .collection("adminauditlogs")
    .find({ _id: { $in: auditLogIds } }, { session, projection: { admin: 1 } })
    .toArray();
  assertSameIds(auditLogs.map((entry) => entry._id), auditLogIds, "Admin audit log IDs");
  if (auditLogs.some((entry) => String(entry.admin) !== String(oldSuperAdminId))) {
    throw new ResetSafetyError("A reviewed audit log belongs to an unexpected account; no changes were made.");
  }

  const applications = await db
    .collection("organizationapplications")
    .find({}, {
      session,
      projection: {
        referenceId: 1,
        organizationName: 1,
        status: 1,
        reviewedBy: 1,
        organization: 1,
        statusHistory: 1,
      },
    })
    .toArray();
  assertSameIds(
    applications.map((application) => application._id),
    [preservedApplicationId],
    "Organization application IDs"
  );
  const application = applications[0];
  const historyReferences = (application.statusHistory || []).filter(
    (entry) => String(entry.actor) === String(oldSuperAdminId)
  );
  if (
    application.referenceId !== "AVX-8F94C15C53" ||
    application.organizationName !== "Kanpur Institute of Technology" ||
    application.status !== "under_review" ||
    String(application.reviewedBy) !== String(oldSuperAdminId) ||
    application.organization ||
    historyReferences.length !== 1
  ) {
    throw new ResetSafetyError("The preserved KIT application differs from the reviewed record; no changes were made.");
  }

  return {
    counts,
    userIds: testUserIds.map(String),
    refreshSessionIds: refreshSessionIds.map(String),
    auditLogIds: auditLogIds.map(String),
    bootstrapClaimToDelete: bootstrapClaim,
    preservedApplication: {
      id: String(preservedApplicationId),
      status: application.status,
      reviewerReferencesToClear: 1 + historyReferences.length,
    },
  };
}

function sameIndexSignatures(before, after) {
  const normalize = (signatures) =>
    Object.fromEntries(
      Object.entries(signatures)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, indexes]) => [name, [...indexes].sort()])
    );
  return JSON.stringify(normalize(before)) === JSON.stringify(normalize(after));
}

function isRemoteHost(host) {
  const normalized = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  const ipVersion = isIP(normalized);
  return !(
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    (ipVersion === 4 && normalized.startsWith("127.")) ||
    (ipVersion === 6 && normalized === "::1")
  );
}

async function verifyResetResult(db, beforeIndexes) {
  const remaining = {
    users: await countDocuments(db, "users", { _id: { $in: testUserIds } }),
    superAdmins: await countDocuments(db, "users", { role: "superAdmin" }),
    refreshsessions: await countDocuments(db, "refreshsessions", {
      _id: { $in: refreshSessionIds },
    }),
    adminauditlogs: await countDocuments(db, "adminauditlogs", {
      _id: { $in: auditLogIds },
    }),
    bootstrapClaims: await countDocuments(db, "platform_bootstrap"),
    organizations: await countDocuments(db, "organizations"),
  };
  if (Object.values(remaining).some((count) => count !== 0)) {
    throw new ResetSafetyError("Post-reset verification found reviewed records still present.");
  }

  const application = await db.collection("organizationapplications").findOne(
    { _id: preservedApplicationId },
    {
      projection: {
        referenceId: 1,
        organizationName: 1,
        status: 1,
        reviewedBy: 1,
        organization: 1,
        statusHistory: 1,
      },
    }
  );
  if (
    !application ||
    application.referenceId !== "AVX-8F94C15C53" ||
    application.organizationName !== "Kanpur Institute of Technology" ||
    application.status !== "under_review" ||
    application.reviewedBy ||
    application.organization ||
    application.statusHistory?.length !== 2 ||
    application.statusHistory[0].status !== "pending" ||
    application.statusHistory[1].status !== "under_review" ||
    (application.statusHistory || []).some(
      (entry) => String(entry.actor) === String(oldSuperAdminId)
    )
  ) {
    throw new ResetSafetyError("Post-reset verification failed for the preserved KIT application.");
  }

  const afterIndexes = await readIndexSignatures(db);
  if (!sameIndexSignatures(beforeIndexes, afterIndexes)) {
    throw new ResetSafetyError("Post-reset index verification failed; database indexes may have changed.");
  }
  return {
    remainingReviewedRecords: remaining,
    preservedApplication: {
      id: String(preservedApplicationId),
      status: application.status,
      reviewerReferencesToRemovedUser: 0,
    },
    indexesUnchanged: true,
  };
}

async function executeReset(db) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(
      async () => {
        const plan = await inspectReviewedRecords(db, session);

        const applicationUpdate = await db.collection("organizationapplications").updateOne(
          {
            _id: preservedApplicationId,
            reviewedBy: oldSuperAdminId,
            "statusHistory.actor": oldSuperAdminId,
          },
          {
            $unset: { reviewedBy: "" },
            $set: { "statusHistory.$[history].actor": null },
          },
          {
            arrayFilters: [{ "history.actor": oldSuperAdminId }],
            session,
          }
        );
        if (applicationUpdate.matchedCount !== 1 || applicationUpdate.modifiedCount !== 1) {
          throw new ResetSafetyError("Could not safely clear the test reviewer from the preserved application.");
        }

        const deletions = [
          ["refreshsessions", refreshSessionIds],
          ["adminauditlogs", auditLogIds],
        ];
        for (const [collectionName, ids] of deletions) {
          const result = await db.collection(collectionName).deleteMany(
            { _id: { $in: ids } },
            { session }
          );
          if (result.deletedCount !== ids.length) {
            throw new ResetSafetyError(`Could not safely remove the reviewed ${collectionName} records.`);
          }
        }

        if (plan.bootstrapClaimToDelete) {
          const result = await db.collection("platform_bootstrap").deleteOne(
            {
              _id: plan.bootstrapClaimToDelete.id,
              owner: oldSuperAdminId,
            },
            { session }
          );
          if (result.deletedCount !== 1) {
            throw new ResetSafetyError("Could not safely remove the confirmed test bootstrap claim.");
          }
        }

        const userResult = await db.collection("users").deleteMany(
          { _id: { $in: testUserIds } },
          { session }
        );
        if (userResult.deletedCount !== testUserIds.length) {
          throw new ResetSafetyError("Could not safely remove the reviewed test accounts.");
        }
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      }
    );
  } finally {
    await session.endSession();
  }
}

async function main() {
  const mode = resolveResetMode(process.env);
  if (!process.env.MONGO_URI) {
    throw new ResetSafetyError("MONGO_URI must be configured; no database was changed.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
    autoIndex: false,
  });
  const db = mongoose.connection.db;
  const databaseName = db.databaseName;
  const targetMode = assertSafeResetTarget({
    env: process.env,
    databaseName,
    isRemote: isRemoteHost(mongoose.connection.host),
  });
  const beforeIndexes = await readIndexSignatures(db);
  const plan = await inspectReviewedRecords(db);
  const report = {
    mode: targetMode,
    database: databaseName,
    changes: {
      delete: {
        users: testUsers.length,
        refreshsessions: refreshSessionIds.length,
        adminauditlogs: auditLogIds.length,
        platformBootstrapClaims: plan.bootstrapClaimToDelete ? 1 : 0,
      },
      update: {
        preservedOrganizationApplicationReviewerReferences: 2,
      },
    },
    preserved: {
      organizationApplication: plan.preservedApplication,
      organizations: "No organization records are modified or deleted.",
      organizationSeedSource: "No source files or seed records are modified.",
      indexes: indexCount(beforeIndexes),
      emailConfiguration: "No environment configuration is modified.",
    },
    affectedIds: {
      users: plan.userIds,
      refreshsessions: plan.refreshSessionIds,
      adminauditlogs: plan.auditLogIds,
      platformBootstrapClaim: plan.bootstrapClaimToDelete,
      preservedApplication: plan.preservedApplication.id,
    },
  };

  if (targetMode === "dry-run") {
    console.log(JSON.stringify({ ...report, databaseChanged: false }, null, 2));
    return;
  }

  await executeReset(db);
  const verification = await verifyResetResult(db, beforeIndexes);
  console.log(
    JSON.stringify(
      { ...report, databaseChanged: true, verification },
      null,
      2
    )
  );
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main()
    .catch((error) => {
      if (error?.code === 20 || /Transaction numbers are only allowed/i.test(error?.message || "")) {
        console.error("Reset failed: the database does not support transactions; no reset was committed.");
      } else {
        const message =
          error instanceof ResetSafetyError
            ? error.message
            : "Database operation failed; error details suppressed.";
        console.error(`Reset failed safely: ${message}`);
      }
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState) {
        await mongoose.disconnect().catch(() => {});
      }
    });
}
