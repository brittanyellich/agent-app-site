import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCESS_SECONDS, IDLE_SECONDS, MAX_SECONDS, connectorTokenLifetimes } from "./connector-lifetime.js";

test("refresh uses the 30-day idle window without sliding past the original 90-day cap", () => {
  const issued = 1830000000;
  assert.deepEqual(connectorTokenLifetimes(issued, issued), {
    accessTokenTTL: ACCESS_SECONDS, refreshTokenTTL: IDLE_SECONDS, refreshTokenIdleTTL: IDLE_SECONDS,
  });
  assert.deepEqual(connectorTokenLifetimes(issued, issued + MAX_SECONDS - 90), {
    accessTokenTTL: 90, refreshTokenTTL: 90, refreshTokenIdleTTL: 90,
  });
  assert.equal(connectorTokenLifetimes(issued, issued + MAX_SECONDS), null);
  assert.equal(connectorTokenLifetimes(undefined, issued), null);
});
