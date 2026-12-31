// Used only over SSH. Export member labels and sides without any credentials.
import { loadHousehold } from "../config/household.ts";
const { names, sides } = loadHousehold();
const members = Object.entries(names).map(([id, name]) => [
  id,
  { name, side: sides[id] },
]);
console.log(JSON.stringify(Object.fromEntries(members)));
