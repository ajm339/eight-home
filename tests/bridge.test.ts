import "./fixtures/context.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { createBridge } from "../src/bridge.ts";
import { fulfillment, mockPod } from "./fixtures/bridge.ts";
import type {
  Provider,
  BedState,
  HomeRequest,
  Execution,
} from "../src/google/types.ts";
import { planWake } from "../src/alarms/plan.ts";
import { once } from "node:events";
import { nonce } from "../src/config/store.ts";

function fixture() {
  const data: Record<string, BedState> = {
    jo: { side: "right", on: true, level: 0, online: true },
    sam: { side: "left", on: true, level: 1, online: true },
  };
  const writes: unknown[] = [];
  const provider: Provider = {
    profiles: Object.keys(data),
    read: (id) => ({ ...data[id] }),
    set: (id, v) => {
      writes.push({ id, v });
      Object.assign(data[id], v);
    },
  };
  const handle = fulfillment(provider, "home");
  return { handle, data, writes, provider };
}
function request<I extends string, P = undefined>(
  intent: I,
  payload?: P,
  requestId = "1",
) {
  return {
    requestId,
    inputs: [
      { intent: `action.devices.${intent}` as const, payload: payload as P },
    ],
  };
}
function command(
  id: string,
  command: string,
  params: Execution["params"] & { deactivate?: boolean },
) {
  return request("EXECUTE", {
    commands: [
      {
        devices: [{ id }],
        execution: [{ command: "action.devices.commands." + command, params }],
      },
    ],
  });
}
function mode(id: string, level: number) {
  return command(id, "SetModes", {
    updateModeSettings: { warmth: "level_" + level },
  });
}
test("SYNC exposes both named sides and all 21 levels, QUERY reads separate values", async () => {
  const { handle } = fixture();
  const sync = await handle(request("SYNC"));
  assert.deepEqual(
    sync.payload.devices.map((d) => d.name.name),
    ["Jo's Bed", "Sam's Bed"],
  );
  assert.equal(
    sync.payload.devices[1].attributes.availableModes[0].settings.length,
    21,
  );
  const query = await handle(
    request("QUERY", { devices: [{ id: "jo" }, { id: "sam" }] }),
  );
  assert.equal(query.payload.devices.jo.currentModeSettings.warmth, "level_0");
  assert.equal(query.payload.devices.sam.currentModeSettings.warmth, "level_1");
});
for (const id of ["jo", "sam"]) {
  test(
    "Routes power and warmth only to " +
      id +
      " without an acknowledgement round trip",
    async () => {
      const { handle, writes } = fixture();
      const change = mode(id, -3);
      const [one, two] = await Promise.all([handle(change), handle(change)]);
      assert.equal(one.payload.commands[0].status, "SUCCESS");
      assert.deepEqual(one, two);
      await handle({ ...command(id, "OnOff", { on: false }), requestId: "2" });
      assert.deepEqual(writes, [
        { id, v: { level: -3 } },
        { id, v: { on: false } },
      ]);
    },
  );
}
test("No command if offline, side mismatch, out of range, unknown side or unverified degrees", async () => {
  const { handle, data, writes } = fixture();
  data.jo.side = "left";
  data.sam.online = false;
  let i = 0;
  for (const cmd of [
    mode("jo", 3),
    mode("sam", 4),
    mode("other", 0),
    mode("jo", 11),
    command("sam", "SetTemperature", { temperature: 30 }),
  ]) {
    const r = await handle({ ...cmd, requestId: String(++i) });
    assert.equal(r.payload.commands[0].status, "ERROR");
  }
  data.jo.side = "right";
  data.jo.on = false;
  const result = await handle({ ...mode("jo", 2), requestId: "off" });
  assert.equal(result.payload.commands[0].status, "SUCCESS");
  assert.deepEqual(writes, [{ id: "jo", v: { level: 2, on: true } }]);
});
test("A successful write response without matching readback is not success", async () => {
  const { provider } = fixture();
  provider.set = () => {};
  assert.equal(
    (await fulfillment(provider, "home")(mode("jo", -3))).payload.commands[0]
      .status,
    "ERROR",
  );
});
test("Next wake only. A replacement comes before the skip and never edits a recurring time", () => {
  const alarms = [
    { id: "a", next: 200, recurring: true, enabled: true },
    { id: "b", next: 300, recurring: true, enabled: true },
  ];
  assert.deepEqual(planWake({ alarms, now: 100 }), [
    { op: "skipNext", id: "a", expectedNext: 200 },
  ]);
  assert.deepEqual(
    planWake({ alarms, now: 100, replacement: 250 }).map((x) => x.op),
    ["createOneTime", "verifyOneTime", "skipNext"],
  );
  assert.throws(() => planWake({ alarms, now: 100, replacement: 301 }));
  assert.throws(() => planWake({ alarms: [...alarms, alarms[0]], now: 100 }));
  assert.deepEqual(
    (planWake({ alarms, now: 201 })[0] as { id: string }).id,
    "b",
  );
});
test("Local HTTP linking, single-use code, bearer auth, token refresh, control and disconnect", async (t) => {
  let grant: import("../src/bridge.ts").Grant | null | undefined;
  const { provider, writes } = fixture();
  const secret = nonce(),
    pair = nonce();
  const server = createBridge({
    provider,
    project: "eight-home",
    secret,
    agent: "test",
    readGrant: async () => grant,
    writeGrant: async (g) => {
      grant = g;
    },
    redeem: async (key) => key === pair,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin =
    "http://127.0.0.1:" +
    (server.address() as import("node:net").AddressInfo).port;
  const post = (path: string, body: URLSearchParams | string, headers = {}) =>
    fetch(origin + path, { method: "POST", redirect: "manual", headers, body });
  const redirect_uri =
    "https://oauth-redirect.googleusercontent.com/r/eight-home";
  const client_id = "eight-home";
  const query = new URLSearchParams({
    redirect_uri,
    client_id,
    state: "round-trip",
    response_type: "code",
  });
  const auth = "/authorize?" + query;
  const page = await (await fetch(origin + auth)).text();
  assert.match(page, /No email is sent/);
  assert.ok(!page.includes(secret) && !page.includes(pair));
  const wrong = await post(auth, "key=incorrect");
  assert.equal(wrong.status, 401);
  assert.match(await wrong.text(), /Code invalid or expired/);
  assert.equal(
    (await post(auth.replace("googleusercontent", "example"), "key=" + pair))
      .status,
    400,
  );
  const res = await post(auth, "key=" + pair);
  assert.equal(res.status, 302);
  const url = new URL(res.headers.get("location")!);
  assert.equal(url.searchParams.get("state"), "round-trip");
  const token = (params: Record<string, string>) =>
    post(
      "/token",
      new URLSearchParams({ client_id, client_secret: secret, ...params }),
    );
  const code = {
    grant_type: "authorization_code",
    code: url.searchParams.get("code")!,
    redirect_uri,
  };
  const creds = await (await token(code)).json();
  assert.ok(creds.refresh_token);
  assert.equal((await token(code)).status, 400);
  const invoke = (input: HomeRequest, bearer: string) =>
    post("/fulfillment", JSON.stringify(input), {
      Authorization: "Bearer " + bearer,
    });
  assert.equal((await invoke(mode("jo", 3), "invalid")).status, 401);
  assert.deepEqual(writes, []);
  const fresh = {
    grant_type: "refresh_token",
    refresh_token: creds.refresh_token,
  };
  const refreshed = await (await token(fresh)).json();
  assert.equal((await invoke(request("SYNC"), creds.access_token)).status, 401);
  const now = (cmd: HomeRequest) => invoke(cmd, refreshed.access_token);
  assert.equal(
    (await (await now(request("SYNC"))).json()).payload.devices.length,
    2,
  );
  assert.equal(
    (await (await now(mode("sam", -2))).json()).payload.commands[0].status,
    "SUCCESS",
  );
  assert.deepEqual(writes, [{ id: "sam", v: { level: -2 } }]);
  assert.equal((await now(request("DISCONNECT"))).status, 200);
  assert.equal((await now(request("SYNC"))).status, 401);
  assert.equal((await token(fresh)).status, 400);
});

test("Household sides match the simulated Pod status", async () => {
  const { handle } = fixture();
  const {
    payload: { devices },
  } = await handle(request("SYNC"));
  const nicknames = Object.fromEntries(
    devices.map((d) => [d.id, d.name.nicknames]),
  );
  assert.ok(nicknames.jo.includes("right side of the bed"));
  assert.ok(nicknames.sam.includes("left side of the bed"));
});

import { liveProvider } from "../src/eight-sleep/provider.ts";
test("Real adapter handles null dial when off, never falls back and rechecks assignment before writes", async () => {
  let side = "right",
    on = false;
  const changes: unknown[] = [];
  const provider = await liveProvider({
    credential: async (id) => (id === "jo" ? { access_token: "test" } : null),
    session: async (id, fn) =>
      fn(
        mockPod(async (tool, p) => {
          assert.equal(id, "jo");
          if (tool === "get_device_status")
            return {
              hasDevice: true,
              isOnline: true,
              away: { isAway: false },
              side,
            };
          if (tool === "list_alarms") throw Error("alarm lookup unavailable");
          if (tool === "get_temperature_settings")
            return {
              currentState: on ? "on" : "off",
              currentLevel: on ? 9.3 : null,
            };
          changes.push([tool, p]);
          on = !!p.on;
        }),
      ),
  });
  const run = fulfillment(provider, "test");
  assert.deepEqual(
    (await run(request("SYNC"))).payload.devices.map((d) => d.id),
    ["jo"],
  );
  const q = await run(request("QUERY", { devices: [{ id: "jo" }] }));
  assert.deepEqual(q.payload.devices.jo, {
    on: false,
    online: true,
    status: "SUCCESS",
  });
  const power = (id: string) => command(id, "OnOff", { on: true });
  const denied = await run(power("sam"));
  assert.equal(denied.payload.commands[0].errorCode, "deviceNotFound");
  const result = await run({ ...power("jo"), requestId: "next" });
  assert.equal(result.payload.commands[0].status, "SUCCESS");
  side = "left";
  await assert.rejects(
    async () => provider.set("jo", { on: false }),
    /deviceNotReady/,
  );
  assert.deepEqual(changes, [["set_pod_power", { on: true }]]);
});

import { enroll } from "../src/cli/enroll.ts";
test("Reauthorization preserves a previous grant on wrong side and replaces only the intended profile", async () => {
  const credentials: Record<string, unknown> = {
    jo: "expired",
    sam: "untouched",
  };
  const token = {
    access_token: "new",
    refresh_token: "renewable",
    user_id: "member-one",
    scope: "read_device write_device",
    expires: Date.now() + 300000,
  };
  let side = "left";
  const session: NonNullable<Parameters<typeof enroll>[2]> = async (
    bearer,
    fn,
  ) =>
    fn(
      mockPod(async (tool) => {
        assert.equal(tool, "get_device_status");
        assert.equal(bearer, "new");
        return { hasDevice: true, side };
      }),
    );
  const save = async (k: string, v: unknown) => {
    credentials[k] = v;
  };
  await assert.rejects(enroll("jo", token, session, save), /Wrong bed side/);
  assert.equal(credentials.jo, "expired");
  side = "right";
  await assert.rejects(
    enroll("jo", { ...token, refresh_token: undefined }, session, save),
  );
  await enroll("jo", token, session, save);
  assert.deepEqual(credentials, { jo: token, sam: "untouched" });
});

test("Pod 4 power readback accepts smart:bedtime at a fractional dial level without repeating the write", async () => {
  let active = false,
    writes = 0;
  const provider = await liveProvider({
    credential: async (id) => (id === "jo" ? { access_token: "test" } : null),
    session: async (id, fn) =>
      fn(
        mockPod(async (name, args) => {
          if (name === "get_device_status")
            return {
              hasDevice: true,
              side: "right",
              isOnline: true,
              away: { isAway: false },
            };
          if (name === "get_temperature_settings")
            return active
              ? { currentState: "smart:bedtime", currentLevel: -9.2 }
              : { currentState: "off", currentLevel: null };
          assert.equal(name, "set_pod_power");
          active = !!args.on;
          writes++;
        }),
      ),
  });
  const handle = fulfillment(provider, "test");
  const cmd = command("jo", "OnOff", { on: true });
  for (const requestId of ["initial", "second"]) {
    const result = (await handle({ ...cmd, requestId })).payload.commands[0];
    assert.equal(result.status, "SUCCESS");
    assert.equal(result.states.on, true);
    assert.equal(result.states.currentModeSettings.warmth, "level_-9");
  }
  assert.equal(writes, 1);
});

test("Grouped actions and missing member targets cannot affect the only linked side", async () => {
  const { provider, writes } = fixture();
  const handle = fulfillment(
    {
      ...provider,
      profiles: ["jo"],
      alarm: async (...args) => {
        writes.push(args);
        throw Error("Unexpected alarm");
      },
    },
    "home",
  );
  const off = (id: string) =>
    command(id, "OnOff", { on: false }).inputs[0].payload.commands[0];
  const grouped = off("jo");
  grouped.devices.push({ id: "sam" });
  let i = 0;
  for (const commands of [
    [grouped],
    [off("jo"), off("sam-alarm")],
    [off("sam")],
    [off("sam-alarm")],
    [off("jo-alarm"), off("jo")],
  ]) {
    const result = await handle(request("EXECUTE", { commands }, String(++i)));
    assert.ok(result.payload.commands.every((c) => c.status === "ERROR"));
    assert.deepEqual(writes, []);
  }
});

test("Google polling reports status, coalesces duplicate reads, and drops old state on control", async () => {
  const { provider, data } = fixture();
  let count = 0;
  const handler = fulfillment(
    {
      ...provider,
      read: (id) => {
        count++;
        return { ...data[id] };
      },
      alarm: async () => ({ online: true, on: true }),
    },
    "home",
  );
  const query = async () =>
    (
      await handler(
        request("QUERY", {
          devices: [{ id: "jo" }, { id: "sam" }],
        }),
      )
    ).payload.devices;
  const [first] = await Promise.all([query(), query()]);
  for (const d of Object.values(first)) assert.equal(d.status, "SUCCESS");
  assert.equal(count, 2);
  await handler(command("jo", "OnOff", { on: false }));
  assert.equal((await query()).jo.on, false);
  assert.equal(count, 5);
});
test("Offline or failed reads never leave a member stuck offline", async () => {
  const { provider, data } = fixture();
  let n = 0;
  const handler = fulfillment(
    {
      ...provider,
      read: (id) => {
        if (++n === 1) throw Error("transient");
        return { ...data[id], online: n > 2 };
      },
    },
    "home",
  );
  const query = async () =>
    (await handler(request("QUERY", { devices: [{ id: "jo" }] }))).payload
      .devices.jo;
  assert.equal((await query()).status, "ERROR");
  assert.equal((await query()).status, "OFFLINE");
  assert.equal((await query()).status, "SUCCESS");
});

test("Only beds expose wake time and alarm controls, with no switch or scene targets", async () => {
  const { provider } = fixture();
  const run = fulfillment(
    {
      ...provider,
      alarm: async () => {
        throw Error("Unexpected alarm");
      },
    },
    "home",
  );
  const {
    payload: { devices },
  } = await run(request("SYNC"));
  assert.deepEqual(
    devices.map((d) => d.id),
    ["jo", "sam"],
  );
  for (const d of devices) {
    assert.equal(d.type, "action.devices.types.BED");
    assert.ok(d.traits.includes("action.devices.traits.Toggles"));
    assert.deepEqual(
      d.attributes.availableToggles!.map((t) => t.name),
      ["alarm"],
    );
    const [warmth, wake] = d.attributes.availableModes;
    assert.equal(warmth.settings.length, 21);
    assert.equal(wake.name, "wake_time");
    assert.equal(wake.settings.length, 96);
    assert.deepEqual(
      wake.settings.find((s) => s.setting_name === "wake_0700")!
        .setting_values[0].setting_synonym,
      ["7:00 AM", "7 AM"],
    );
  }
});

test("Stale targets and ambiguous bed commands cannot change a wake time or power", async () => {
  const { provider, writes } = fixture();
  const run = fulfillment(
    {
      ...provider,
      alarm: async (...a) => {
        writes.push(a);
        throw Error("Unexpected alarm");
      },
    },
    "home",
  );
  const wake = (id: string, key = "wake_0700") =>
    command(id, "SetModes", { updateModeSettings: { wake_time: key } })
      .inputs[0].payload.commands[0];
  const a = wake("jo"),
    b = wake("sam");
  for (const groups of [
    [a, b],
    [a, wake("jo", "wake_0630")],
    [{ ...a, devices: [...a.devices, ...b.devices] }],
    [{ ...a, execution: [...a.execution, ...b.execution] }],
  ]) {
    const result = await run(request("EXECUTE", { commands: groups }, nonce()));
    assert.ok(result.payload.commands.every((c) => c.status === "ERROR"));
  }
  for (const c of [
    command("jo-alarm", "OnOff", { on: false }),
    command("jo-tomorrow-0700", "ActivateScene", { deactivate: false }),
    command("jo", "SetModes", {
      updateModeSettings: { wake_time: "wake_0700", warmth: "level_3" },
    }),
    command("jo", "SetModes", {
      updateModeSettings: { wake_time: "wake_0702" },
    }),
    command("jo", "SetToggles", { updateToggleSettings: { alarm: true } }),
    command("sam", "SetToggles", {
      updateToggleSettings: { alarm: false, other: true },
    }),
  ])
    assert.equal(
      (await run({ ...c, requestId: nonce() })).payload.commands[0].status,
      "ERROR",
    );
  assert.deepEqual(writes, []);
});

test("Alarm stop reports verified power off, time changes and normal power commands stay separate", async () => {
  const { provider, writes, data } = fixture();
  const changes: unknown[] = [];
  const run = fulfillment(
    {
      ...provider,
      alarm: async (id, change) => {
        changes.push([id, change.time, change.tomorrow]);
        if (change.time === null) data[id].on = false;
        return {
          online: true,
          on: change.time !== null,
          stop: change.time === null ? "skipped" : undefined,
          ring: change.time
            ? { time: change.time, key: "test", at: 1 }
            : undefined,
        };
      },
    },
    "home",
  );
  const send = async (
    id: string,
    type: string,
    params: NonNullable<Execution["params"]>,
  ) =>
    (await run({ ...command(id, type, params), requestId: nonce() })).payload
      .commands[0];
  const off = await send("sam", "SetToggles", {
    updateToggleSettings: { alarm: false },
  });
  assert.deepEqual(off.states, {
    online: true,
    on: false,
    currentToggleSettings: { alarm: false },
  });
  assert.equal(data.sam.on, false);
  data.jo.on = false;
  const moved = await send("jo", "SetModes", {
    updateModeSettings: { wake_time: "wake_0700" },
  });
  assert.deepEqual(moved.states, {
    online: true,
    currentModeSettings: { wake_time: "wake_0700" },
    currentToggleSettings: { alarm: true },
  });
  assert.equal(data.jo.on, false);
  assert.deepEqual(writes, []);
  data.sam.on = true;
  await send("sam", "OnOff", { on: false });
  assert.deepEqual(changes, [
    ["sam", null, undefined],
    ["jo", "07:00", true],
  ]);
  assert.deepEqual(writes, [{ id: "sam", v: { on: false } }]);
});

test("A provider acknowledgement without matching wake time cannot be reported as success", async () => {
  const { provider } = fixture();
  for (const ring of [undefined, { time: "08:00", key: "test", at: 1 }]) {
    const run = fulfillment(
      { ...provider, alarm: async () => ({ online: true, on: true, ring }) },
      "home",
    );
    const result = await run(
      command("jo", "SetModes", {
        updateModeSettings: { wake_time: "wake_0700" },
      }),
    );
    assert.deepEqual(result.payload.commands, [
      { ids: ["jo"], status: "ERROR", errorCode: "transientError" },
    ]);
  }
});
