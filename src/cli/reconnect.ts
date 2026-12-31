#!/usr/bin/env node
// Load the entire handoff before waiting for the browser. Updating this file
// during login cannot change which steps this process executes afterward.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  chmodSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

process.umask(0o077);
const [member, host = "eight-home"] = process.argv.slice(2);
if (
  !/^[a-z]{2,24}$/.test(member || "") ||
  !/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]*$/.test(host)
)
  throw Error("Usage: deploy/reconnect MEMBER_ID [ssh-host]");
const config = join(homedir(), ".config", "eight-home");
const opts = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"];
const sshConfig = join(config, "ssh.conf");
if (existsSync(sshConfig)) opts.push("-F", sshConfig);
function remote(command: string, input?: Buffer) {
  return execFileSync("ssh", [...opts, host, command], {
    encoding: "utf8",
    input,
    timeout: 45000,
    stdio: ["pipe", "pipe", "inherit"],
  });
}
const base = "/var/lib/eight-home/.config/eight-home/";
const client = remote("cat " + base + "client.json");
// Keep a setup computer compatible with servers installed before the TS migration.
const household = remote(
  "cd /opt/eight-home && if test -f src/cli/export-household.ts; then sudo -Hu eight-home /opt/node24/bin/node src/cli/export-household.ts; else cat " +
    base +
    "household.json; fi",
);
if (
  !JSON.parse(client).client_id ||
  !Object.hasOwn(JSON.parse(household), member)
)
  throw Error("Check the VPS client and member configuration");
const key = createHash("sha256")
  .update(JSON.stringify([host, client, household, member]))
  .digest("hex");
const stage = join(config, "pending", key);
mkdirSync(stage, { recursive: true, mode: 0o700 });
chmodSync(stage, 0o700);
const file = join(stage, member + ".json");
const lock = join(stage, "running");
if (existsSync(lock)) {
  const pid = Number(readFileSync(lock, "utf8"));
  try {
    process.kill(pid, 0);
    throw Error("Sign-in already running for this member");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
    rmSync(lock);
  }
}
writeFileSync(lock, String(process.pid), { flag: "wx" });
try {
  for (const [name, data] of [
    ["client", client],
    ["household", household],
  ])
    writeFileSync(join(stage, name + ".json"), data, { mode: 0o600 });
  if (
    existsSync(file) &&
    JSON.parse(readFileSync(file, "utf8")).expires <= Date.now()
  )
    rmSync(file);
  if (!existsSync(file)) {
    const env: NodeJS.ProcessEnv = { ...process.env, EIGHT_HOME_DIR: stage };
    for (const key of Object.keys(env))
      if (key.startsWith("EIGHT_MEMBER_") || key === "EIGHT_ROOM")
        delete env[key];
    execFileSync(process.execPath, ["src/cli/login.ts", member], {
      cwd: new URL("../../", import.meta.url),
      env,
      stdio: "inherit",
    });
  } else console.log("Resuming a pending sign-in for this member.");
  if (!existsSync(file)) throw Error("No new authorization");
  const command =
    'cd /opt/eight-home && { entry=enroll.js; if test -f src/cli/enroll.ts; then entry=src/cli/enroll.ts; fi; } && sudo -Hu eight-home /opt/node24/bin/node "$entry" ' +
    member +
    " && systemctl restart eight-home && curl --retry 6 --retry-delay 1 --retry-connrefused -fs http://127.0.0.1:49383/health >/dev/null && systemctl is-active --quiet eight-home && echo HANDOFF_OK";
  for (let attempt = 0; ; attempt++) {
    try {
      const response = remote(command, readFileSync(file));
      if (
        !response.includes("Verified member and installed credentials.") ||
        !response.trimEnd().endsWith("HANDOFF_OK")
      )
        throw Error("Missing verification");
      break;
    } catch (e) {
      if ((e as { status?: number }).status === 42) {
        rmSync(file);
        throw Error(
          "Rejected account or side. Sign in with the correct account.",
        );
      }
      if (attempt > 0)
        throw Error(
          "Transfer unconfirmed. Reopen recovery to retry while the authorization is still valid.",
        );
      console.error("Transfer unconfirmed. Retrying the same approval once.");
    }
  }
  rmSync(file);
  console.log(
    "Verified member and installed credentials. Service active. Ask Google to sync devices.",
  );
} catch (e) {
  console.error(
    e instanceof Error && !("status" in e)
      ? e.message
      : "Sign-in did not finish. Reopen recovery to retry.",
  );
  process.exitCode = 1;
} finally {
  rmSync(lock, { force: true });
}
