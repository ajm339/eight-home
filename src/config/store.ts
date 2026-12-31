import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { timingSafeEqual, randomBytes, createHash } from "node:crypto";

export const directory =
  process.env.EIGHT_HOME_DIR || join(homedir(), ".config", "eight-home");
export const nonce = () => randomBytes(32).toString("base64url");
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
export async function load<T>(key: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(join(directory, key + ".json"), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}
export async function save(key: string, value: unknown) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const target = join(directory, key + ".json");
  const path = target + "." + nonce();
  await writeFile(path, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  await rename(path, target);
}

export function same(a: unknown, b: unknown) {
  return (
    typeof a === "string" &&
    !!a &&
    typeof b === "string" &&
    !!b &&
    timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))
  );
}
