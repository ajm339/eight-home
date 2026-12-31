import "./fixtures/context.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { directory } from "../src/config/store.ts";
import { loadHousehold, householdFromEnv } from "../src/config/household.ts";
import { fulfillment } from "./fixtures/bridge.ts";

const single = {
  EIGHT_MEMBER_1_ID: "guest",
  EIGHT_MEMBER_1_NAME: "Ren",
  EIGHT_MEMBER_1_SIDE: "left",
};
const second = {
  EIGHT_MEMBER_2_ID: "other",
  EIGHT_MEMBER_2_NAME: "Lee",
  EIGHT_MEMBER_2_SIDE: "right",
};
const temporary = () => mkdtempSync(join(directory, "config-"));

test("A single process override replaces both file members, including in Google SYNC", async () => {
  const home = loadHousehold(
    { ...single, EIGHT_ROOM: "Guest suite" },
    directory,
  );
  assert.deepEqual(home.names, { guest: "Ren" });
  const run = fulfillment(
    {
      profiles: ["guest", "jo", "sam"],
      read: () => assert.fail(),
      set: () => assert.fail(),
    },
    "synthetic",
    Date.now,
    home,
  );
  const {
    payload: { devices },
  } = await run({
    requestId: "one",
    inputs: [{ intent: "action.devices.SYNC" }],
  });
  assert.equal(devices.length, 1);
  assert.equal(devices[0].id, "guest");
  assert.equal(devices[0].name.name, "Ren's Bed");
  assert.equal(devices[0].roomHint, "Guest suite");
  assert.ok(devices[0].name.nicknames.includes("left side of the bed"));
});

test("Incomplete, duplicate or unexpected member variables never fall back to a valid file", () => {
  assert.deepEqual(householdFromEnv({ ...single, ...second }).sides, {
    guest: "left",
    other: "right",
  });
  for (const bad of [
    { EIGHT_MEMBER_1_ID: "guest" },
    { ...single, EIGHT_MEMBER_2_ID: "other" },
    { ...single, ...second, EIGHT_MEMBER_2_SIDE: "left" },
    { ...single, ...second, EIGHT_MEMBER_2_NAME: "ren" },
    { ...single, ...second, EIGHT_MEMBER_2_ID: "guest" },
    { ...single, EIGHT_MEMBER_3_NAME: "extra" },
    { ...single, EIGHT_MEMBER_1_ID: "grant" },
    { ...single, EIGHT_ROOM: " " },
  ])
    assert.throws(() => loadHousehold(bad, directory));
});
test("Legacy installs retain IDs until a member block is supplied", () => {
  const dir = temporary();
  assert.throws(() => loadHousehold({}, dir), /EIGHT_MEMBER/);
  writeFileSync(
    join(dir, "household.json"),
    JSON.stringify({ original: { name: "Ren", side: "left" } }),
  );
  writeFileSync(join(dir, ".env"), 'EIGHT_ROOM="Spare room"');
  const legacy = loadHousehold({}, dir);
  assert.deepEqual(legacy.names, { original: "Ren" });
  assert.equal(legacy.room, "Spare room");
  writeFileSync(join(dir, ".env"), "EIGHT_MEMBER_1_NAME=Ren");
  assert.throws(() => loadHousehold({}, dir), /SIDE/);
  writeFileSync(
    join(dir, ".env"),
    "EIGHT_MEMBER_1_NAME=Ren\nEIGHT_MEMBER_1_ID=guest\nEIGHT_MEMBER_1_SIDE=right",
  );
  assert.deepEqual(loadHousehold({}, dir).sides, { guest: "right" });
});
test("Voice scripts use the configured member and room without a real grant", () => {
  const output = execFileSync(
    process.execPath,
    ["src/cli/voice-script.ts", "guest", "power"],
    {
      encoding: "utf8",
      env: { ...process.env, ...single, EIGHT_ROOM: "Spare room" },
    },
  );
  assert.match(output, /Ren's side - Spare room/);
  assert.doesNotMatch(output, /Jo's|Sam's|Bedroom/);
});

test(
  "The actual server starts through a symlink in isolated simulation mode",
  { timeout: 10000 },
  async (t) => {
    const dir = temporary();
    writeFileSync(
      join(dir, ".env"),
      "EIGHT_MEMBER_1_ID=guest\nEIGHT_MEMBER_1_NAME=Ren\nEIGHT_MEMBER_1_SIDE=right",
    );
    const env = {
      ...process.env,
      EIGHT_HOME_DIR: dir,
      EIGHT_MODE: "simulation",
      EIGHT_PORT: "0",
    };
    execFileSync(process.execPath, ["src/cli/setup.ts", "example-home"], {
      env,
    });
    const link = join(dir, "start.ts");
    symlinkSync(resolve("src/server.ts"), link);
    const child = spawn(process.execPath, [link], { cwd: dir, env });
    t.after(() => {
      child.kill();
    });
    const output = await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() =>
        assert.fail("Server exited before listening"),
      ),
    ]);
    const port = String(output[0]).match(/port (\d+)/)?.[1];
    assert.ok(port);
    const base = "http://127.0.0.1:" + port;
    assert.deepEqual(await (await fetch(base + "/health")).json(), {
      ok: true,
    });
    assert.equal(
      (await fetch(base + "/fulfillment", { method: "POST" })).status,
      401,
    );
  },
);
