import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { directory } from "./store.ts";

export type Side = "left" | "right";
export type Household = ReturnType<typeof loadHousehold>;
type Environment = Record<string, string | undefined>;
const reserved = new Set([
  "google",
  "grant",
  "client",
  "pair",
  "email",
  "household",
  "constructor",
  "prototype",
  "clock",
  "alarm",
  "bed",
  "left",
  "right",
]);

export function parseHousehold(config: unknown) {
  if (!config || typeof config !== "object" || Array.isArray(config))
    throw Error("Configure one or two members in .env");
  const entries = Object.entries(config);
  if (entries.length < 1 || entries.length > 2)
    throw Error("Configure one or two members in .env");
  const names: Record<string, string> = {},
    sides: Record<string, Side> = {},
    seen = new Set<string>();
  for (const [id, entry] of entries) {
    if (!/^[a-z]{2,24}$/.test(id) || reserved.has(id))
      throw Error("Choose a unique lowercase member ID");
    const { name, side } = entry ?? {};
    if (
      typeof name !== "string" ||
      name !== name.trim() ||
      !/^\p{L}[\p{L}\p{M} ’'-]{0,30}$/u.test(name) ||
      seen.has(name.toLowerCase())
    )
      throw Error("Use distinct member names");
    if (
      (side !== "left" && side !== "right") ||
      Object.values(sides).includes(side)
    )
      throw Error("Assign each side only once");
    seen.add(name.toLowerCase());
    names[id] = name;
    sides[id] = side;
  }
  return { names: Object.freeze(names), sides: Object.freeze(sides) };
}

// Treat a household as one unit. Never mix member identities from two sources.
export function householdFromEnv(env: Environment) {
  const entries: [string, { name: string; side: string }][] = [];
  for (const key of Object.keys(env)) {
    if (
      key.startsWith("EIGHT_MEMBER_") &&
      !/^EIGHT_MEMBER_[12]_(ID|NAME|SIDE)$/.test(key)
    )
      throw Error("Unknown member setting. Check .env.example");
  }
  for (const slot of [1, 2]) {
    const prefix = "EIGHT_MEMBER_" + slot + "_";
    const id = env[prefix + "ID"],
      name = env[prefix + "NAME"],
      side = env[prefix + "SIDE"];
    if (slot === 2 && [id, name, side].every((value) => value === undefined))
      continue;
    if (!id || !name || !side)
      throw Error("Set ID, NAME and SIDE for " + prefix + "*");
    if (entries.some(([other]) => id === other))
      throw Error("Duplicate member ID");
    entries.push([id, { name, side }]);
  }
  return parseHousehold(Object.fromEntries(entries));
}

function readEnv(path: string): Environment | undefined {
  try {
    return parseEnv(readFileSync(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
const hasMembers = (env: Environment) =>
  Object.keys(env).some((k) => k.startsWith("EIGHT_MEMBER_"));
// Process overrides replace the whole member list. Only room can be set separately.
export function loadHousehold(env: Environment = process.env, dir = directory) {
  const file = readEnv(join(dir, ".env")) ?? {};
  const room = env.EIGHT_ROOM ?? file.EIGHT_ROOM ?? "Bedroom";
  if (!room.trim() || /[\r\n]/.test(room)) throw Error("Invalid EIGHT_ROOM");
  const source = hasMembers(env) ? env : hasMembers(file) ? file : undefined;
  if (source) return { ...householdFromEnv(source), room };
  // Compatibility with releases predating .env. Never use this after a partial member override.
  let legacy: unknown;
  try {
    legacy = JSON.parse(readFileSync(join(dir, "household.json"), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw Error(
        "Set EIGHT_MEMBER_1_ID, NAME and SIDE in the private .env file",
      );
    throw Error("Cannot read legacy household configuration");
  }
  return { ...parseHousehold(legacy), room };
}
