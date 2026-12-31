import "./fixtures/context.ts";
import { directory } from "../src/config/store.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  statSync,
  existsSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

function harness(label: string) {
  const root = join(directory, label);
  mkdirSync(join(root, "deploy"), { recursive: true });
  mkdirSync(join(root, "src/cli"), { recursive: true });
  copyFileSync("src/cli/reconnect.ts", join(root, "src/cli/reconnect.ts"));
  const script = join(root, "deploy", "reconnect");
  const reset = () => copyFileSync("deploy/reconnect", script);
  reset();
  writeFileSync(join(root, "package.json"), '{"type":"module"}');
  writeFileSync(
    join(root, "src/cli/login.ts"),
    `
 import {appendFileSync,writeFileSync} from "node:fs";
 appendFileSync("logins","x");
 // Reproduce a checkout edit while the browser is waiting.
 writeFileSync("deploy/reconnect","#!/bin/sh\\nexit 97\\n");
 writeFileSync(process.env.EIGHT_HOME_DIR+"/sam.json",JSON.stringify({expires:Date.now()+600000,access_token:"private-fixture"}),{mode:0o600});
 `,
  );
  writeFileSync(
    join(root, "ssh"),
    `#!/bin/sh
case "$*" in
 *client.json) echo '{"client_id":"example"}';;
 *export-household.ts*) echo '{"sam":{"name":"Sam","side":"left"}}';;
 *src/cli/enroll.ts*sam*)
   grep -q private-fixture || exit 9
   printf x >> attempts
   case "$MODE" in
    fail) exit 255;;
    reject) exit 42;;
    silent) exit 0;;
   esac
   echo 'Verified member and installed credentials.'
   echo HANDOFF_OK;;
 *) exit 2;;
esac`,
    { mode: 0o700 },
  );
  function run(mode: string) {
    const result = spawnSync(script, ["sam"], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: root,
        PATH: root + ":" + process.env.PATH,
        MODE: mode,
      },
    });
    assert.doesNotMatch(result.stdout + result.stderr, /private-fixture/);
    return result;
  }
  const pending = join(root, ".config", "eight-home", "pending");
  return {
    run,
    reset,
    count: (name: string) => readFileSync(join(root, name), "utf8").length,
    file: () => join(pending, readdirSync(pending)[0], "sam.json"),
  };
}
test("Changing the launcher during sign-in cannot skip installation", () => {
  const h = harness("edit");
  const result = h.run("ok");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(h.count("attempts"), 1);
  assert.equal(existsSync(h.file()), false);
});
for (const mode of ["fail", "silent"])
  test("Resume after " + mode + " transfer without another login", () => {
    const h = harness(mode);
    assert.equal(h.run(mode).status, 1);
    assert.equal(h.count("attempts"), 2);
    assert.equal(statSync(h.file()).mode & 0o777, 0o600);
    h.reset();
    const result = h.run("ok");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(h.count("logins"), 1);
    assert.equal(existsSync(h.file()), false);
  });
test("Rejected member is discarded without retrying", () => {
  const h = harness("wrong");
  assert.equal(h.run("reject").status, 1);
  assert.equal(h.count("attempts"), 1);
  assert.equal(existsSync(h.file()), false);
});

test("A lost SSH reply after installation cannot roll back a refreshed token", async () => {
  const { save, load, digest } = await import("../src/config/store.ts");
  const submitted = JSON.stringify({ access_token: "stale" });
  const current = {
    access_token: "rotated",
    handoffReceipt: digest(submitted),
  };
  await save("sam", current);
  const result = spawnSync(process.execPath, ["src/cli/enroll.ts", "sam"], {
    encoding: "utf8",
    input: submitted,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await load("sam"), current);
});
