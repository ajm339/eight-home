import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
import "./fixtures/context.ts";
import { directory, digest, load } from "../src/config/store.ts";

test("setup waits for pairing and clipboard mode keeps the code out of stdout", async () => {
  execFileSync(process.execPath, ["src/cli/setup.ts", "example-home"]);
  assert.equal(await load("pair"), undefined);
  const env = { ...process.env, PATH: directory + ":" + process.env.PATH };
  const stub = (name: string, script: string) =>
    writeFileSync(directory + "/" + name, "#!/bin/sh\n" + script, {
      mode: 0o700,
    });
  stub("ssh", "exec node --input-type=module");
  stub("pbcopy", 'cat > "$EIGHT_HOME_DIR/clipboard"');
  const run = (...args: string[]) =>
    execFileSync("deploy/pair", args, { env, encoding: "utf8" });
  const out = run("--copy");
  const key = readFileSync(directory + "/clipboard", "utf8");
  assert.match(key, /^[a-zA-Z0-9_-]{18}$/);
  assert.ok(!out.includes(key));
  assert.equal((await load<{ hash: string }>("pair"))?.hash, digest(key));
  assert.equal(await load("pair-display"), null);
  const second = run().trim().split("\n").at(-1)!;
  assert.notEqual(key, second);
  assert.equal((await load<{ hash: string }>("pair"))?.hash, digest(second));
});
