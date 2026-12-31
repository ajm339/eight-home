import "./fixtures/context.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { liveProvider } from "../src/eight-sleep/provider.ts";
import { guardChanges } from "../src/alarms/guard.ts";
import type { Alarm, Attempt } from "../src/alarms/types.ts";
import { fulfillment, mockPod } from "./fixtures/bridge.ts";

const morning = Date.parse("2027-01-04T06:00:00-05:00");
async function setup(onList = () => {}, others: Alarm[] = []) {
  const alarm: Alarm = {
    id: "wake",
    enabled: true,
    time: "07:00",
    next_ring: "2027-01-04T07:00:00-05:00",
    repeat_days: ["monday", "tuesday"],
    one_time: false,
    smart_wake: false,
    vibration: { enabled: true, strength: "high", pattern: "intense" },
    skipping_next: false,
  };
  const state = {
    on: true,
    timezone: "America/New_York",
    online: true,
    wrongSide: false,
    away: false,
    ignorePower: false,
    dropReply: false,
    clearSnooze: false,
    empty: false,
    revertSkip: false,
  };
  const writes: unknown[] = [];
  const history = new Map<string, Attempt[]>();
  const provider = await liveProvider({
    credential: async () => ({ access_token: "fake" }),
    guard: guardChanges(
      async (key) => history.get(key),
      async (key, v) => {
        history.set(key, v);
      },
    ),
    session: async (id, run) =>
      run(
        mockPod(async (tool, p) => {
          if (tool === "get_device_status")
            return {
              hasDevice: true,
              side: (id === "jo") !== state.wrongSide ? "right" : "left",
              isOnline: state.online,
              away: { isAway: state.away },
            };
          if (tool === "get_temperature_settings")
            return {
              currentState: state.on ? "on" : "off",
              currentLevel: state.on ? 2 : null,
            };
          if (tool === "list_alarms") {
            onList();
            return structuredClone({
              timezone: state.timezone,
              alarms: state.empty ? [] : [alarm, ...others],
              next_alarm:
                !state.empty && alarm.enabled && !alarm.skipping_next
                  ? alarm
                  : (others.find((a) => a.enabled && !a.skipping_next) ?? null),
            });
          }
          writes.push([id, tool, p]);
          if (tool === "update_alarm") {
            assert.equal(p.alarm_id, alarm.id);
            if (p.skip_next) alarm.skipping_next = true;
            if (p.enabled === false) alarm.enabled = false;
          } else if (tool === "set_pod_power") {
            if (!state.ignorePower) state.on = !!p.on;
            if (state.clearSnooze) alarm.snoozing = false;
            if (state.revertSkip) alarm.skipping_next = false;
            if (state.dropReply) throw Error("lost reply");
          } else assert.fail("Unexpected tool");
        }),
      ),
  });
  const handle = fulfillment(provider, "fake");
  const send = async (id = "jo", requestId = "stop", power = false) => {
    const command = power ? "OnOff" : "SetToggles";
    const params = power
      ? { on: false }
      : { updateToggleSettings: { alarm: false } };
    return (
      await handle({
        requestId,
        inputs: [
          {
            intent: "action.devices.EXECUTE",
            payload: {
              commands: [
                {
                  devices: [{ id }],
                  execution: [
                    { command: "action.devices.commands." + command, params },
                  ],
                },
              ],
            },
          },
        ],
      })
    ).payload.commands[0];
  };
  return { alarm, state, writes, send };
}
const off = (id = "jo") => [id, "set_pod_power", { on: false }];

test("Alarm off skips today's repeat then powers down just that member, even with a lost reply", async (t) => {
  t.mock.method(Date, "now", () => morning);
  const { send, alarm, state, writes } = await setup();
  state.dropReply = true;
  const result = await send();
  assert.equal(result.status, "SUCCESS");
  assert.deepEqual(result.states, {
    on: false,
    online: true,
    currentToggleSettings: { alarm: false },
  });
  assert.equal(alarm.enabled, true);
  assert.deepEqual(alarm.repeat_days, ["monday", "tuesday"]);
  assert.equal(state.on, false);
  assert.deepEqual(await send(), result);
  assert.equal((await send("jo", "repeat")).errorCode, "alreadyInState");
  assert.deepEqual(writes, [
    ["jo", "update_alarm", { alarm_id: "wake", skip_next: true }],
    off(),
  ]);
});
test("One-time wake-up on the other side is disabled only for that member", async (t) => {
  t.mock.method(Date, "now", () => morning);
  const { send, alarm, writes } = await setup();
  alarm.one_time = true;
  alarm.repeat_days = [];
  assert.equal((await send("sam")).status, "SUCCESS");
  assert.deepEqual(writes, [
    ["sam", "update_alarm", { alarm_id: "wake", enabled: false }],
    off("sam"),
  ]);
});
test("Ordinary bed off never writes an alarm", async (t) => {
  t.mock.method(Date, "now", () => morning);
  const { send, writes } = await setup();
  assert.equal((await send("jo", "power", true)).status, "SUCCESS");
  assert.deepEqual(writes, [off()]);
});
for (const scenario of [
  "tomorrow",
  "after ring",
  "empty",
  "already skipped",
  "active snooze cleared",
  "local midnight",
]) {
  test(scenario + " powers down without editing the schedule", async (t) => {
    t.mock.method(Date, "now", () =>
      scenario === "local midnight"
        ? Date.parse("2027-01-04T04:59:59Z")
        : morning,
    );
    const { send, alarm, state, writes } = await setup();
    if (scenario === "tomorrow") alarm.next_ring = "2027-01-05T07:00:00-05:00";
    if (scenario === "after ring")
      alarm.next_ring = "2027-01-04T05:59:00-05:00";
    if (scenario === "empty") state.empty = true;
    if (scenario === "already skipped") alarm.skipping_next = true;
    if (scenario === "active snooze cleared") {
      alarm.snoozing = true;
      state.clearSnooze = true;
    }
    const result = await send();
    assert.equal(result.status, "SUCCESS");
    assert.deepEqual(result.states, { online: true, on: false });
    assert.deepEqual(writes, [off()]);
  });
}
for (const scenario of [
  "snoozing",
  "ringing",
  "imminent",
  "power ignored",
  "skip reverted",
]) {
  test(scenario + " cannot produce a false success", async (t) => {
    t.mock.method(Date, "now", () => morning);
    const { send, alarm, state, writes } = await setup();
    if (scenario === "snoozing") alarm.snoozing = true;
    if (scenario === "ringing") alarm.ringing = true;
    if (scenario === "imminent") alarm.next_ring = "2027-01-04T06:00:03-05:00";
    if (scenario === "power ignored") state.ignorePower = true;
    if (scenario === "skip reverted") state.revertSkip = true;
    assert.equal((await send()).errorCode, "transientError");
    if (!state.ignorePower && !state.revertSkip)
      assert.deepEqual(writes, [off()]);
    else assert.equal(writes.length, 2);
  });
}
test("A bed already off still allows a same-day skip", async (t) => {
  t.mock.method(Date, "now", () => morning);
  const { send, state, writes } = await setup();
  state.on = false;
  assert.equal((await send()).status, "SUCCESS");
  assert.deepEqual(writes, [
    ["jo", "update_alarm", { alarm_id: "wake", skip_next: true }],
  ]);
});
test("Offline, away, wrong side, or invalid timezone blocks writes", async (t) => {
  t.mock.method(Date, "now", () => morning);
  for (const override of [
    { online: false },
    { away: true },
    { wrongSide: true },
    { timezone: "invalid" },
  ]) {
    const { send, state, writes } = await setup();
    Object.assign(state, override);
    assert.equal((await send()).status, "ERROR");
    assert.deepEqual(writes, []);
  }
});

test("A request crossing Pod midnight must not skip the new day's ring", async (t) => {
  let clock = Date.parse("2027-01-04T04:59:59Z");
  t.mock.method(Date, "now", () => clock);
  const { send, writes } = await setup(() => {
    clock += 2000;
  });
  assert.equal((await send()).status, "ERROR");
  assert.deepEqual(writes, []);
});
test("A replacement above an already skipped repeat leaves both weekly schedules intact", async (t) => {
  t.mock.method(Date, "now", () => morning);
  const repeat = {
    id: "weekday",
    time: "05:45",
    next_ring: "2027-01-05T05:45:00-05:00",
    one_time: false,
    enabled: true,
    skipping_next: true,
    repeat_days: ["tuesday"],
    smart_wake: false,
    thermal: { enabled: true, level: 4 },
  };
  const weekend = {
    ...repeat,
    id: "weekend",
    next_ring: "2027-01-09T09:00:00-05:00",
    time: "09:00",
    repeat_days: ["saturday"],
    skipping_next: false,
  };
  const others = [repeat, weekend];
  const baseline = structuredClone(others);
  const { send, writes, alarm } = await setup(undefined, others);
  alarm.one_time = true;
  alarm.repeat_days = [];
  assert.equal((await send()).status, "SUCCESS");
  assert.deepEqual(writes, [
    ["jo", "update_alarm", { alarm_id: "wake", enabled: false }],
    off(),
  ]);
  assert.deepEqual(others, baseline);
});
