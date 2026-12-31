import { loadHousehold } from "../config/household.ts";
import { connect, powerState } from "../eight-sleep/client.ts";
import { load, save } from "../config/store.ts";

import {
  calibration,
  type CalibrationPoint,
} from "../eight-sleep/temperature.ts";
const [id, display] = process.argv.slice(2);
const household = loadHousehold();
const { sides } = household;
if (!Object.hasOwn(sides, id) || !/^\d{2,3}$/.test(display ?? ""))
  throw Error("Usage: node src/cli/calibrate.ts MEMBER CURRENT_DISPLAY_F");
const level = await connect(household, id, async (call) => {
  const status = await call("get_device_status");
  if (!status?.hasDevice || !status.isOnline || status.side !== sides[id])
    throw Error("Check device and member");
  const t = await call("get_temperature_settings");
  if (
    !powerState(t.currentState, t.currentLevel) ||
    !t.usesRealTemperatures ||
    typeof t.currentLevel !== "number" ||
    !Number.isFinite(t.currentLevel)
  )
    throw Error("Cannot record a temperature while off or in dial view");
  return t.currentLevel;
});
const key = "temperatures-" + id;
const rows = (await load<CalibrationPoint[]>(key)) ?? [];
const f = Number(display);
if (!rows.some((row) => row.f === f && row.level === level))
  rows.push({ f, level });
calibration(rows);
await save(key, rows);
console.log(
  "Recorded",
  rows.length,
  "calibration point(s). Restart the service and sync devices.",
);
