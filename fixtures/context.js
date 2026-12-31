// Never use real device credentials or household configuration in unit tests.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "bed-test-"));
writeFileSync(
  join(dir, "household.json"),
  JSON.stringify({
    jo: { name: "Jo", side: "right" },
    sam: { name: "Sam", side: "left" },
  }),
);
process.env.EIGHT_HOME_DIR = dir;
process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
