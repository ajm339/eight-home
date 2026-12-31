import { load } from "./oauth.js";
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
export function parseHousehold(config) {
  const members = Object.entries(config ?? {});
  if (members.length < 1 || members.length > 2)
    throw Error("Configure one or two members in household.json");
  const names = {},
    sides = {},
    seen = new Set();
  for (const [id, entry] of members) {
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
      !["left", "right"].includes(side) ||
      Object.values(sides).includes(side)
    )
      throw Error("Assign each side only once");
    seen.add(name.toLowerCase());
    names[id] = name;
    sides[id] = side;
  }
  return {
    names: Object.freeze(names),
    sides: Object.freeze(sides),
  };
}
export const { names, sides } = parseHousehold(await load("household"));
