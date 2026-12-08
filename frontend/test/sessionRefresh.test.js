import assert from "node:assert/strict";
import test from "node:test";
import {
  createSingleFlightRefresh,
  retryAfterRefresh,
} from "../src/api/sessionRefresh.js";

test("concurrent expired requests share one refresh operation", async () => {
  let resolveRefresh;
  let refreshCount = 0;
  const refresh = createSingleFlightRefresh(() => {
    refreshCount += 1;
    return new Promise((resolve) => {
      resolveRefresh = resolve;
    });
  });

  const first = refresh();
  const second = refresh();
  await Promise.resolve();
  assert.equal(refreshCount, 1);
  resolveRefresh("new-access-token");
  assert.deepEqual(await Promise.all([first, second]), [
    "new-access-token",
    "new-access-token",
  ]);
});

test("a request retries once after renewal and cannot enter a refresh loop", async () => {
  const config = {};
  let refreshCount = 0;
  let retryCount = 0;
  const result = await retryAfterRefresh({
    config,
    refresh: async () => { refreshCount += 1; },
    retry: async (retriedConfig) => {
      retryCount += 1;
      assert.equal(retriedConfig, config);
      return "response";
    },
  });

  assert.equal(result, "response");
  assert.equal(config._avonexRetry, true);
  assert.equal(refreshCount, 1);
  assert.equal(retryCount, 1);
  await assert.rejects(
    retryAfterRefresh({ config, refresh: async () => {}, retry: async () => {} }),
    /already been retried/
  );
});

test("a failed refresh never retries the request", async () => {
  const config = {};
  const refreshError = new Error("temporary network failure");
  let retryCount = 0;

  await assert.rejects(
    retryAfterRefresh({
      config,
      refresh: async () => { throw refreshError; },
      retry: async () => { retryCount += 1; },
    }),
    (error) => error === refreshError
  );
  assert.equal(retryCount, 0);
  assert.equal(config._avonexRetry, undefined);
});
