import "./fixtures/context.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { calibration } from "../src/eight-sleep/temperature.ts";
import { fulfillment, mockPod } from "./fixtures/bridge.ts";
import type { BedState } from "../src/google/types.ts";
// Synthetic mapping, never installed as real household data.
const map = calibration([
  { f: 77, level: -3 },
  { f: 80, level: -1 },
  { f: 85, level: 1 },
]);
test("Member-specific measurements override the approximate curve", () => {
  assert.equal(map.levelForCelsius(26.66667), -1);
  assert.equal(map.levelForCelsius(26.5), -1);
  assert.equal(map.levelForCelsius(27), 0);
  assert.equal(map.levelForCelsius("26.5"), undefined);
  assert.equal(calibration([]).convert(80, "F"), 0);
  assert.throws(() => calibration([{ f: 80, level: 10.3 }]));
  assert.throws(() =>
    calibration([
      { f: 80, level: 1 },
      { f: 81, level: 1 },
    ]),
  );
});
test("Google temperature command selects Sam only and rejects unmapped setpoints", async () => {
  const data: Record<string, BedState> = {
    jo: { online: true, on: true, level: 2, side: "right" },
    sam: { online: true, on: true, level: 1, side: "left" },
  };
  const writes: unknown[] = [];
  const handle = fulfillment(
    {
      profiles: Object.keys(data),
      degrees: { sam: map },
      read: (id) => ({ ...data[id] }),
      set: (id, p) => {
        writes.push([id, p]);
        Object.assign(data[id], p);
      },
    },
    "test",
  );
  const sync = await handle({
    requestId: "s",
    inputs: [{ intent: "action.devices.SYNC" }],
  });
  assert.equal(sync.payload.devices[1].attributes.temperatureUnitForUX, "F");
  assert.equal(
    sync.payload.devices[0].attributes.temperatureUnitForUX,
    undefined,
  );
  const send = (id: string, temperature: number) =>
    handle({
      requestId: id + temperature,
      inputs: [
        {
          intent: "action.devices.EXECUTE",
          payload: {
            commands: [
              {
                devices: [{ id }],
                execution: [
                  {
                    command: "action.devices.commands.SetTemperature",
                    params: { temperature },
                  },
                ],
              },
            ],
          },
        },
      ],
    });
  assert.equal(
    (await send("sam", 26.67)).payload.commands[0].status,
    "SUCCESS",
  );
  assert.equal((await send("sam", 55)).payload.commands[0].status, "ERROR");
  assert.equal((await send("jo", 26.67)).payload.commands[0].status, "ERROR");
  assert.deepEqual(writes, [["sam", { level: -1 }]]);
});
test("Default dial curve supports all three units, clamps no invalid requests and honors observed fractional points", () => {
  const { convert } = calibration();
  for (const [input, unit, expected] of [
    [80, "F", 0],
    [26.5, "C", 0],
    [108, "F", 9],
    [42.2, "C", 9],
    [9.3, "level", 9],
    [-3, "level", -3],
    [55, "F", -10],
    [110, "F", 10],
  ] as const)
    assert.equal(convert(input, unit), expected);
  for (const [amount, unit] of [
    [111, "F"],
    [45, "C"],
    [-11, "level"],
    [NaN, "F"],
    [1, "K"],
  ] as const)
    assert.throws(() => convert(amount, unit));
  const sequence = Array.from({ length: 56 }, (_, i) => convert(i + 55, "F"));
  assert.deepEqual(
    sequence,
    sequence.toSorted((a, b) => a - b),
  );
  assert.equal(calibration([{ f: 80, level: -0.7 }]).convert(80, "F"), -1);
});

test("Active dial levels yield estimated setpoints for relative changes without claiming a sensor reading", async () => {
  const degrees = calibration();
  for (let level = -10; level <= 10; level++) {
    const setpoint = degrees.setpoint(level);
    assert.equal(degrees.levelForCelsius(setpoint), level);
    if (level < 10)
      assert.ok(
        degrees.levelForCelsius(
          Math.min(degrees.setpoint(10), setpoint + 1.5),
        )! > level,
      );
    if (level > -10)
      assert.ok(
        degrees.levelForCelsius(
          Math.max(degrees.setpoint(-10), setpoint - 1.5),
        )! < level,
      );
  }
  let time = 0;
  const device = { side: "left", online: true, on: true, level: -1 };
  const handle = fulfillment(
    {
      profiles: ["sam"],
      degrees: { sam: map },
      read: () => device,
      set: () => assert.fail(),
    },
    "test",
    () => time,
  );
  const query = async () =>
    (
      await handle({
        requestId: "q",
        inputs: [
          {
            intent: "action.devices.QUERY",
            payload: { devices: [{ id: "sam" }] },
          },
        ],
      })
    ).payload.devices.sam;
  const active = await query();
  assert.equal(active.temperatureSetpointCelsius, ((80 - 32) * 5) / 9);
  assert.equal("temperatureAmbientCelsius" in active, false);
  device.on = false;
  time += 12001;
  assert.equal((await query()).temperatureSetpointCelsius, undefined);
});

test("An 80 F request starts only the selected side at neutral in one Pod call, then reads it back", async () => {
  const { liveProvider } = await import("../src/eight-sleep/provider.ts");
  const calls: unknown[] = [];
  let on = false;
  const provider = await liveProvider({
    credential: async () => ({ access_token: "fixture" }),
    session: async (id, fn) =>
      fn(
        mockPod(async (tool, args) => {
          assert.equal(id, "sam");
          if (tool === "get_device_status")
            return {
              hasDevice: true,
              side: "left",
              isOnline: true,
              away: { isAway: false },
            };
          if (tool === "get_temperature_settings")
            return {
              currentState: on ? "manual" : "off",
              currentLevel: on ? 0 : null,
            };
          calls.push([tool, args]);
          on = true;
        }),
      ),
  });
  const h = fulfillment(provider, "fixture");
  const response = await h({
    requestId: "temp",
    inputs: [
      {
        intent: "action.devices.EXECUTE",
        payload: {
          commands: [
            {
              devices: [{ id: "sam" }],
              execution: [
                {
                  command: "action.devices.commands.SetTemperature",
                  params: { temperature: 26.67 },
                },
              ],
            },
          ],
        },
      },
    ],
  });
  assert.equal(response.payload.commands[0].states.on, true);
  assert.deepEqual(calls, [["set_pod_power", { on: true, level: 0 }]]);
});
