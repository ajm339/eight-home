import "./fixtures/context.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { parseHousehold } from "../src/config/household.ts";
test("Private household maps user-defined IDs and spoken device names", () => {
  const config = {
    first: { name: "Jo", side: "right" },
    second: { name: "Sam", side: "left" },
  };
  const { names, sides } = parseHousehold(config);
  assert.equal(names.first, "Jo");
  assert.equal(sides.second, "left");
  for (const invalid of [
    {},
    { client: config.first },
    { first: config.first, second: config.first },
    { first: config.first, second: { name: "Jo", side: "left" } },
    { first: { name: "<script>", side: "left" } },
    { first: { name: "Jo", side: "unknown" } },
  ])
    assert.throws(() => parseHousehold(invalid));
});

test("Only power scripts remain and never mention alarms", async () => {
  const { script } = await import("../src/cli/voice-script.ts");
  for (const id of ["jo", "sam"]) {
    for (const kind of ["skip", "tomorrow"])
      assert.throws(() => script(id, kind), /Only power/);
    const result = script(id, "power", "Bedroom");
    assert.equal(result.automations.length, 2);
    for (const { actions, starters } of result.automations) {
      assert.equal(actions[0].type, "device.command.OnOff");
      assert.equal(starters.length, 1);
      for (const { is } of starters) {
        assert.ok(is.toLowerCase().includes(id));
        assert.doesNotMatch(is, /alarm/i);
        assert.equal(is.startsWith("Turn on"), actions[0].on);
      }
    }
  }
});

test("Per-member phrase choices preserve word order and cannot cross power targets", async () => {
  const { script } = await import("../src/cli/voice-script.ts");
  const selected = { on: ["sideThe", "side"], off: ["eightSleepEnd"] };
  const {
    automations: [on, off],
  } = script("jo", "power", "Bedroom", selected);
  assert.deepEqual(
    on.starters.map((s) => s.is),
    ["Turn on Jo's side of the bed", "Turn on Jo's side of bed"],
  );
  assert.equal(off.starters[0].is, "Turn Jo's Eight Sleep off");
  assert.equal(off.actions[0].devices, "Jo's side - Bedroom");
  assert.equal(off.actions[0].on, false);
  assert.equal(on.actions[0].on, true);
  for (const bad of [
    {},
    { on: ["bed"] },
    { on: [], off: ["bed"] },
    { on: ["bed", "bed"], off: ["bed"] },
    { on: ["alarm"], off: ["bed"] },
  ])
    assert.throws(() => script("sam", "power", "Bedroom", bad));
});
