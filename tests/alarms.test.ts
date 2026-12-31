import "./fixtures/context.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type {
  AlarmCall,
  AlarmCreate,
  Attempt,
  Snapshot,
  Alarm,
} from "../src/alarms/types.ts";
import { changeNext as changeAlarm } from "../src/alarms/changes.ts";
type MockCall = (name: string, args?: MockArgs) => Promise<unknown>;
function changeNext(
  call: MockCall,
  ...args: [time: string | null, now: number, tomorrow?: boolean]
) {
  return changeAlarm(call as AlarmCall, ...args);
}
import { guardChanges } from "../src/alarms/guard.ts";

import { fulfillment, mockPod, type MockArgs } from "./fixtures/bridge.ts";
import type { HomeRequest, Execution } from "../src/google/types.ts";
import { PodRateLimit } from "../src/errors.ts";
import { connectBearer } from "../src/eight-sleep/client.ts";
import { liveProvider } from "../src/eight-sleep/provider.ts";
const now = Date.parse("2027-01-03T20:00:00-05:00");
function fixture() {
  const original = {
    id: "base",
    time: "05:45",
    one_time: false,
    next_ring: "2027-01-04T05:45:00-05:00",
    enabled: true,
    repeat_days: ["monday"],
    skipping_next: false,
    snoozing: false,
    thermal: { enabled: true, level: 9 },
    vibration: { enabled: true, strength: "low", pattern: "intense" },
    smart_wake: false,
  };
  const alarms: Alarm[] = [original],
    writes: [string, MockArgs][] = [];
  async function call(tool: string, args: MockArgs = {}) {
    if (tool === "list_alarms") {
      const next = alarms
        .filter((a) => a.enabled && !a.skipping_next)
        .sort((a, b) => a.time.localeCompare(b.time))[0];
      return structuredClone({
        alarms,
        next_alarm: next,
        timezone: "America/New_York",
      });
    }
    writes.push([tool, args]);
    if (tool === "create_alarm")
      alarms.push({
        ...(args as AlarmCreate),
        id: "new",
        one_time: true,
        next_ring: "2027-01-04T" + args.time + ":00-05:00",
        repeat_days: [],
      });
    else if (tool === "update_alarm") {
      const a = alarms.find((x) => x.id === args.alarm_id)!;
      if (args.skip_next) a.skipping_next = true;
      if (args.enabled === false) a.enabled = false;
      if (args.time) {
        a.time = args.time;
        a.next_ring = "2027-01-04T" + args.time + ":00-05:00";
      }
    } else throw Error("unexpected tool");
  }
  return { original, alarms, writes, call };
}
test("06:30 replacement is verified before skipping only the next repeating occurrence", async () => {
  const { original, alarms, writes, call } = fixture();
  const before = structuredClone(original);
  await changeNext(call, "06:30", now);
  assert.deepEqual(original, { ...before, skipping_next: true });
  assert.equal(alarms[1].time, "06:30");
  assert.deepEqual(alarms[1].thermal, original.thermal);
  assert.deepEqual(writes[1], [
    "update_alarm",
    { alarm_id: "base", skip_next: true },
  ]);
});
test("A one-off alarm can move without cloning fractional wake settings", async () => {
  const { original, writes, call } = fixture();
  Object.assign(original, {
    one_time: true,
    repeat_days: [],
    thermal: { enabled: true, level: 9.3 },
  });
  await changeNext(call, "06:30", now);
  assert.deepEqual(writes, [
    ["update_alarm", { alarm_id: "base", time: "06:30" }],
  ]);
});
test("One-time replacement rounds fractional thermal only on the copy", async () => {
  const { original, alarms, call } = fixture();
  original.thermal.level = 9.3;
  await changeNext(call, "06:30", now);
  assert.equal(alarms[1].thermal!.level, 9);
  assert.equal(original.thermal.level, 9.3);
  assert.equal(original.time, "05:45");
  assert.equal(original.skipping_next, true);
});
test("Ambiguous dates and snoozing do not risk the original alarm", async () => {
  const { original, writes, call } = fixture();
  await assert.rejects(changeNext(call, "06:30", now - 86400000), /date/);
  original.snoozing = true;
  await assert.rejects(changeNext(call, null, now));
  assert.deepEqual(writes, []);
});
test("No skip if the replacement cannot be verified", async () => {
  const { original, call } = fixture();
  await assert.rejects(
    changeNext(
      async (t: string, p: MockArgs = {}) =>
        t === "create_alarm" ? {} : call(t, p),
      "06:30",
      now,
    ),
  );
  assert.equal(original.skipping_next, false);
});
test("Concurrent changes and replays after restart cannot skip a second alarm", async () => {
  let log: Attempt[] | undefined,
    count = 0;
  const read = async () => structuredClone(log),
    write = async (k: string, v: Attempt[]) => {
      log = structuredClone(v);
    };
  const once = guardChanges(read, write);
  const action = async () => {
    count++;
    return { on: false, online: true };
  };
  const first = once("jo", "req", null, action);
  await assert.rejects(once("jo", "other", null, action));
  await first;
  await guardChanges(read, write)("jo", "req", null, action);
  assert.equal(count, 1);
});
test("Named Google EXECUTE commands go to the exact authenticated member only", async () => {
  const records: unknown[] = [];
  const backend = await liveProvider({
    credential: async () => ({ access_token: "test" }),
    session: (id, fn) =>
      fn(
        mockPod(async (name) => {
          assert.equal(name, "get_device_status");
          return {
            hasDevice: true,
            side: id === "jo" ? "right" : "left",
            away: { isAway: false },
          };
        }),
      ),
    guard: async (id, requestId, time) => {
      records.push([id, time]);
      return {
        online: true,
        on: time !== null,
        stop: time === null ? "skipped" : undefined,
        ring: time ? { time: time.slice(-5), at: 1, key: "test" } : undefined,
      };
    },
  });
  const handler = fulfillment(backend, "fake");
  const send = (id: string, command: string, params: Execution["params"]) =>
    handler({
      requestId: id,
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
    });
  await send("sam", "SetToggles", { updateToggleSettings: { alarm: false } });
  await send("jo", "SetModes", {
    updateModeSettings: { wake_time: "wake_0630" },
  });
  assert.deepEqual(records, [
    ["sam", null],
    ["jo", "tomorrow-06:30"],
  ]);
});
test("A second off request never advances to a future repeating alarm", async () => {
  const { call, alarms, writes } = fixture();
  alarms.push({
    ...alarms[0],
    id: "later",
    time: "08:00",
    next_ring: "2027-01-05T08:00:00-05:00",
  });
  await changeNext(call, null, now);
  await changeNext(call, null, now);
  assert.equal(writes.length, 1);
  assert.equal(alarms[1].skipping_next, false);
});
test("Failed original skip disables the new one-off and preserves the repeating alarm", async () => {
  const { call, alarms, original } = fixture();
  const incomplete = async (t: string, p: MockArgs = {}) => {
    if (t === "update_alarm" && p.skip_next) throw Error("lost connection");
    return call(t, p);
  };
  await assert.rejects(
    changeNext(incomplete, "06:30", now),
    /Original skip failed/,
  );
  assert.equal(original.skipping_next, false);
  assert.equal(alarms[1].enabled, false);
});
test("Acknowledged skip without a state change rolls back only the verified copy", async () => {
  const { call, alarms, original } = fixture();
  const before = structuredClone(original);
  const ignored = async (t: string, p: MockArgs = {}) =>
    t === "update_alarm" && p.skip_next ? {} : call(t, p);
  await assert.rejects(
    changeNext(ignored, "06:30", now),
    /Original skip failed/,
  );
  assert.deepEqual(original, before);
  assert.equal(alarms[1].enabled, false);
});
test("Delayed skip visibility does not cancel the intended replacement", async () => {
  const { call, alarms, writes } = fixture();
  let stale: Snapshot | null | undefined;
  const delayed = async (t: string, p: MockArgs = {}) => {
    if (t === "update_alarm" && p.skip_next) stale = await call("list_alarms");
    if (t === "list_alarms" && stale) {
      const snapshot = stale;
      stale = null;
      return snapshot;
    }
    return call(t, p);
  };
  await changeNext(delayed, "06:30", now);
  assert.equal(alarms[0].skipping_next, true);
  assert.equal(alarms[1].enabled, true);
  assert.equal(writes.length, 2);
});
test("Lost skip response preserves the replacement when readback confirms success", async () => {
  const { call, alarms, writes } = fixture();
  await changeNext(
    async (t: string, p: MockArgs = {}) => {
      const result = await call(t, p);
      if (t === "update_alarm" && p.skip_next) throw Error("response lost");
      return result;
    },
    "06:30",
    now,
  );
  assert.equal(alarms[0].skipping_next, true);
  assert.equal(alarms[1].enabled, true);
  assert.equal(writes.length, 2);
});

test("Tomorrow follows the Pod calendar and refuses today's ring even across UTC midnight", async () => {
  const f = fixture();
  await assert.rejects(
    changeNext(f.call, "06:30", Date.parse("2027-01-04T04:00:00-05:00"), true),
    /not tomorrow/,
  );
  assert.equal(f.writes.length, 0);
  await changeNext(f.call, "06:30", now, true);
  assert.equal(f.alarms[1].time, "06:30");
});
test("Bed mode moves only tomorrow and reads back the changed alarm with bed power off", async (t) => {
  t.mock.method(Date, "now", () => now);
  const f = fixture();
  const provider = await liveProvider({
    credential: async (id) => (id === "jo" ? { access_token: "test" } : null),
    guard: async (_id, _request, _time, run) => run(),
    session: async (id, fn) =>
      fn(
        mockPod(async (tool, p) => {
          assert.equal(id, "jo");
          if (tool === "get_device_status")
            return {
              hasDevice: true,
              isOnline: true,
              side: "right",
              away: { isAway: false },
            };
          if (tool === "get_temperature_settings")
            return { currentState: "off", currentLevel: null };
          return f.call(tool, p);
        }),
      ),
  });
  const run = fulfillment(provider, "home");
  const invoke = async <I extends "QUERY" | "EXECUTE">(
    intent: I,
    payload: HomeRequest["inputs"][number]["payload"],
  ) =>
    (
      await run({
        requestId: intent,
        inputs: [{ intent: `action.devices.${intent}` as const, payload }],
      })
    ).payload;
  const query = async () =>
    (await invoke("QUERY", { devices: [{ id: "jo" }] })).devices.jo;
  assert.equal((await query()).currentModeSettings.wake_time, "wake_0545");
  const reply = await invoke("EXECUTE", {
    commands: [
      {
        devices: [{ id: "jo" }],
        execution: [
          {
            command: "action.devices.commands.SetModes",
            params: { updateModeSettings: { wake_time: "wake_0700" } },
          },
        ],
      },
    ],
  });
  assert.equal(reply.commands[0].status, "SUCCESS");
  assert.deepEqual(await query(), {
    status: "SUCCESS",
    online: true,
    on: false,
    currentToggleSettings: { alarm: true },
    currentModeSettings: { wake_time: "wake_0700" },
  });
  assert.equal(f.original.time, "05:45");
  assert.equal(f.original.skipping_next, true);
  assert.deepEqual(
    f.writes.map(([name]) => name),
    ["create_alarm", "update_alarm"],
  );
});

function oneTime() {
  const f = fixture();
  Object.assign(f.original, {
    time: "08:00",
    next_ring: "2027-01-04T08:00:00-05:00",
    one_time: true,
    repeat_days: [],
  });
  return f;
}

function memoryLog() {
  const logs = new Map();
  return () =>
    guardChanges(
      async (key) => structuredClone(logs.get(key)),
      async (key, value) => {
        logs.set(key, structuredClone(value));
      },
    );
}

async function googleClock(call: MockCall, guard = memoryLog()()) {
  const backend = await liveProvider({
    credential: async () => ({ access_token: "test" }),
    guard,
    session: (id, fn) =>
      fn(
        mockPod(async (name, args) => {
          if (name === "get_device_status")
            return {
              hasDevice: true,
              isOnline: true,
              side: id === "jo" ? "right" : "left",
              away: { isAway: false },
            };
          if (name === "get_temperature_settings")
            return { currentState: "off", currentLevel: null };
          return call(name, args);
        }),
      ),
  });
  const run = fulfillment(backend, "test");
  return async (requestId: string, time: string | null, id = "jo") => {
    const query = time === "query";
    const execution =
      time === null
        ? {
            command: "action.devices.commands.SetToggles",
            params: { updateToggleSettings: { alarm: false } },
          }
        : {
            command: "action.devices.commands.SetModes",
            params: { updateModeSettings: { wake_time: "wake_" + time } },
          };
    const devices = [{ id }];
    const reply = await run({
      requestId,
      inputs: [
        {
          intent: query ? "action.devices.QUERY" : "action.devices.EXECUTE",
          payload: query
            ? { devices }
            : { commands: [{ devices, execution: [execution] }] },
        },
      ],
    });
    return "devices" in reply.payload
      ? reply.payload.devices[id]
      : reply.payload.commands[0];
  };
}

test("Google 8 → 7 → 8 serializes fast edits and waits out stale snapshots in both directions", async (t) => {
  t.mock.method(Date, "now", () => now);
  const f = oneTime();
  const eight = await f.call("list_alarms");
  let stale: Snapshot | null | undefined,
    later = 0;
  const send = await googleClock(async (tool, args = {}) => {
    if (tool === "update_alarm") {
      stale = await f.call("list_alarms");
      later = args.time === "07:00" ? 2 : 0;
    } else if (stale) {
      const old = stale;
      stale = null;
      return old;
    } else if (later && --later === 0) {
      // Keep the first two confirmation reads fresh, then return the
      // pre-change time as the second command's starting snapshot.
      stale = eight;
    }
    return f.call(tool, args);
  });
  const [a, b] = await Promise.all([send("a", "0700"), send("b", "0800")]);
  assert.ok("states" in a && "states" in b);
  assert.equal(a.states.currentModeSettings.wake_time, "wake_0700");
  assert.equal(b.states.currentModeSettings.wake_time, "wake_0800");
  const query = await send("q", "query");
  assert.ok("currentModeSettings" in query);
  assert.equal(query.currentModeSettings.wake_time, "wake_0800");
  assert.deepEqual(
    f.writes.map(([, args]) => args),
    [
      { alarm_id: "base", time: "07:00" },
      { alarm_id: "base", time: "08:00" },
    ],
  );
  assert.equal(f.original.time, "08:00");
});

test("A new Google request after restart edits the same one-time replacement, preserving repeats", async (t) => {
  t.mock.method(Date, "now", () => now);
  const f = fixture(),
    makeGuard = memoryLog();
  const first = await googleClock(f.call, makeGuard());
  assert.equal((await first("a", "0700")).status, "SUCCESS");
  const second = await googleClock(f.call, makeGuard());
  assert.equal((await second("a", "0700")).status, "SUCCESS");
  assert.equal((await second("b", "0800")).status, "SUCCESS");
  assert.equal(f.alarms.length, 2);
  assert.equal(f.original.time, "05:45");
  assert.equal(f.original.skipping_next, true);
  assert.deepEqual(f.writes.at(-1), [
    "update_alarm",
    { alarm_id: "new", time: "08:00" },
  ]);
  assert.equal(f.writes.length, 3);
});

test("Unchanged time and duplicate skip return alreadyInState without extra writes", async (t) => {
  t.mock.method(Date, "now", () => now);
  const f = oneTime(),
    send = await googleClock(f.call);
  assert.deepEqual(await send("one", "0800"), {
    ids: ["jo"],
    status: "ERROR",
    errorCode: "alreadyInState",
  });
  assert.equal(f.writes.length, 0);
  t.mock.method(Date, "now", () => Date.parse("2027-01-04T05:00:00-05:00"));
  assert.equal((await send("skip", null)).status, "SUCCESS");
  assert.equal((await send("again", null)).errorCode, "alreadyInState");
  assert.equal(f.writes.length, 1);
});

test("A false acknowledgement or a briefly visible change never returns Google success", async (t) => {
  t.mock.method(Date, "now", () => now);
  await Promise.all(
    [false, true].map(async (brief) => {
      const f = oneTime(),
        original = await f.call("list_alarms");
      let writes = 0,
        reads = 0;
      const send = await googleClock(async (tool, args = {}) => {
        if (tool === "update_alarm") {
          writes++;
          if (brief) await f.call(tool, args);
          return {};
        }
        if (writes && ++reads > 1) return original;
        return f.call(tool, args);
      });
      assert.deepEqual(await send("a", "0700"), {
        ids: ["jo"],
        status: "ERROR",
        errorCode: "transientError",
      });
      assert.equal((await send("b", "0800")).errorCode, "deviceBusy");
      assert.equal(writes, 1);
    }),
  );
});

test("A dropped write response is reconciled with delayed reads, never a second write", async (t) => {
  t.mock.method(Date, "now", () => now);
  const f = oneTime();
  let fail = false;
  const send = await googleClock(async (tool, args = {}) => {
    if (fail) {
      fail = false;
      throw Error("read timed out");
    }
    const data = await f.call(tool, args);
    if (tool === "update_alarm") {
      fail = true;
      throw Error("lost response");
    }
    return data;
  });
  assert.equal((await send("a", "0700")).status, "SUCCESS");
  assert.equal(f.writes.length, 1);
});

test("Throttling stops reads, persists Retry-After across restart and isolates both members", async (t) => {
  let at = now;
  t.mock.method(Date, "now", () => at);
  const makeGuard = memoryLog();
  const f = oneTime();
  let reads = 0;
  const send = await googleClock(async (tool, args = {}) => {
    if (tool === "list_alarms" && ++reads === 2) throw new PodRateLimit("120");
    return f.call(tool, args);
  }, makeGuard());
  assert.deepEqual(await send("a", "0700"), {
    ids: ["jo"],
    status: "ERROR",
    errorCode: "deviceBusy",
  });
  assert.equal(reads, 2);
  at += 61000;
  const restart = await googleClock(f.call, makeGuard());
  assert.equal((await restart("b", "0800")).errorCode, "deviceBusy");
  assert.equal(f.writes.length, 1);
  const sam = oneTime();
  assert.equal(
    (await (await googleClock(sam.call, makeGuard()))("c", "0700", "sam"))
      .status,
    "SUCCESS",
  );
  at += 60000;
  assert.equal((await restart("d", "0800")).status, "SUCCESS");
  assert.equal(f.writes.length, 2);
});

test("MCP HTTP 429 propagates its retry time without leaking the response body", async (t) => {
  t.mock.method(Date, "now", () => now);
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("private", {
        status: 429,
        headers: { "Retry-After": new Date(now + 120000).toUTCString() },
      }),
  );
  await assert.rejects(
    connectBearer("test", () => assert.fail()),
    (error) =>
      error instanceof PodRateLimit &&
      error.until === now + 120000 &&
      !error.message.includes("private"),
  );
});

test("Skip acknowledged without a change produces a Google error and never skips a second ring", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2027-01-04T05:00:00-05:00"));
  const f = fixture();
  let writes = 0;
  const send = await googleClock(async (tool, args = {}) => {
    if (tool === "update_alarm") {
      writes++;
      return {};
    }
    return f.call(tool, args);
  });
  assert.deepEqual(await send("skip", null), {
    ids: ["jo"],
    status: "ERROR",
    errorCode: "transientError",
  });
  assert.equal(writes, 1);
  assert.equal(f.original.skipping_next, false);
});

test("If an edit is still pending when the queue times out, a correction cannot run later", async () => {
  const guard = memoryLog()();
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = guard("jo", "first", "tomorrow-07:00", async () => {
    await waiting;
    return { on: true, online: true };
  });
  let writes = 0;
  const correction = () =>
    guard("jo", "second", "tomorrow-08:00", async () => {
      writes++;
      return { on: true, online: true };
    });
  await assert.rejects(correction(), /still pending/);
  await assert.rejects(
    guard("jo", "third", null, async () => assert.fail()),
    /in progress/,
  );
  release();
  await first;
  assert.equal(writes, 0);
});
