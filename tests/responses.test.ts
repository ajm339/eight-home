import test from "node:test";
import assert from "node:assert/strict";
import { validateRead } from "../src/eight-sleep/responses.ts";
import "./fixtures/context.ts";
import { save } from "../src/config/store.ts";
import { access } from "../src/eight-sleep/oauth.ts";

test("Reject malformed provider states before deciding which bed or alarm to change", () => {
  assert.throws(() =>
    validateRead("get_device_status", { hasDevice: true, isOnline: true }),
  );
  assert.throws(() =>
    validateRead("get_temperature_settings", {
      currentLevel: "1",
      currentState: "on",
    }),
  );
  const alarm = {
    id: "base",
    enabled: true,
    one_time: false,
    time: "07:00",
    next_ring: "2027-04-01T07:00:00Z",
  };
  const snapshot = { timezone: "UTC", alarms: [alarm], next_alarm: alarm };
  assert.equal(validateRead("list_alarms", snapshot), snapshot);
  assert.throws(() =>
    validateRead("list_alarms", {
      ...snapshot,
      alarms: [{ ...alarm, enabled: "true" }],
    }),
  );
  assert.throws(() =>
    validateRead("list_alarms", { ...snapshot, next_alarm: { id: "other" } }),
  );
  assert.throws(() =>
    validateRead("list_alarms", {
      ...snapshot,
      alarms: [{ ...alarm, snoozing: "false" }],
    }),
  );
});
test("Invalid stored credentials never start a refresh or leak the grant", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail());
  await save("guest", { access_token: "fixture", expires: "wrong" });
  await assert.rejects(access("guest"), /^Error: Invalid stored credential$/);
  assert.equal(fetch.mock.callCount(), 0);
});
