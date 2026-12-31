// Never use real device credentials or household configuration in unit tests.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "bed-test-"));
for (const key of Object.keys(process.env))
  if (key.startsWith("EIGHT_")) delete process.env[key];
writeFileSync(
  join(dir, ".env"),
  [
    "EIGHT_MEMBER_1_ID=jo",
    "EIGHT_MEMBER_1_NAME=Jo",
    "EIGHT_MEMBER_1_SIDE=right",
    "EIGHT_MEMBER_2_ID=sam",
    "EIGHT_MEMBER_2_NAME=Sam",
    "EIGHT_MEMBER_2_SIDE=left",
  ].join("\n"),
);
process.env.EIGHT_HOME_DIR = dir;
process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
