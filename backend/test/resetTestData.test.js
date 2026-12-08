import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSafeResetTarget,
  classifyBootstrapClaim,
  resolveResetMode,
} from "../scripts/resetTestData.js";

const baseEnvironment = {
  RESET_EXPECTED_DB_NAME: "avonex",
  RESET_REMOTE_DATABASE_ACK: "I_CONFIRMED_NON_PRODUCTION",
  RESET_BACKUP_REFERENCE: "verified-test-snapshot",
};

test("test-data reset defaults to dry-run without the exact confirmation", () => {
  assert.equal(resolveResetMode({}), "dry-run");
  assert.throws(() => resolveResetMode({ RESET_TEST_DATA: "yes" }), /must be exactly/);
});

test("reset refuses production and an unreviewed database target", () => {
  assert.throws(
    () =>
      assertSafeResetTarget({
        env: { ...baseEnvironment, NODE_ENV: "production" },
        databaseName: "avonex",
        isRemote: true,
      }),
    /blocked when NODE_ENV is production/
  );
  assert.throws(
    () =>
      assertSafeResetTarget({
        env: { ...baseEnvironment, RESET_EXPECTED_DB_NAME: "production" },
        databaseName: "avonex",
        isRemote: true,
      }),
    /RESET_EXPECTED_DB_NAME/
  );
  assert.throws(
    () =>
      assertSafeResetTarget({
        env: baseEnvironment,
        databaseName: "avonex-production",
        isRemote: true,
      }),
    /does not match/
  );
});

test("remote reset requires explicit non-production and no-backup acknowledgements", () => {
  assert.throws(
    () =>
      assertSafeResetTarget({
        env: { ...baseEnvironment, RESET_REMOTE_DATABASE_ACK: undefined },
        databaseName: "avonex",
        isRemote: true,
      }),
    /RESET_REMOTE_DATABASE_ACK/
  );
  assert.throws(
    () =>
      assertSafeResetTarget({
        env: {
          ...baseEnvironment,
          RESET_TEST_DATA: "RESET_TEST_DATA",
          RESET_BACKUP_REFERENCE: "",
        },
        databaseName: "avonex",
        isRemote: true,
      }),
    /RESET_NO_BACKUP_ACK/
  );
  assert.equal(
    assertSafeResetTarget({
      env: {
        ...baseEnvironment,
        RESET_TEST_DATA: "RESET_TEST_DATA",
        RESET_BACKUP_REFERENCE: "",
        RESET_NO_BACKUP_ACK: "I_ACCEPT_NO_BACKUP",
      },
      databaseName: "avonex",
      isRemote: true,
    }),
    "execute"
  );
});

test("only the exact reset confirmation enables execution", () => {
  assert.equal(
    assertSafeResetTarget({
      env: { ...baseEnvironment, RESET_TEST_DATA: "RESET_TEST_DATA" },
      databaseName: "avonex",
      isRemote: true,
    }),
    "execute"
  );
  assert.equal(
    assertSafeResetTarget({
      env: { RESET_EXPECTED_DB_NAME: "avonex" },
      databaseName: "avonex",
      isRemote: false,
    }),
    "dry-run"
  );
});

test("only the reviewed test Super Admin bootstrap claim is eligible for deletion", () => {
  assert.equal(classifyBootstrapClaim([]), null);
  assert.deepEqual(
    classifyBootstrapClaim([{ _id: "super-admin", owner: "6ae3a1442fa964f59c45329f" }]),
    { id: "super-admin", owner: "6ae3a1442fa964f59c45329f" }
  );
  assert.throws(
    () => classifyBootstrapClaim([{ _id: "super-admin", owner: "another-owner" }]),
    /not confirmed/
  );
});
