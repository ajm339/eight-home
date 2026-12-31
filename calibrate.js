import { connect, sides, powerState } from "./pod.js";
import { load, save } from "./oauth.js";
import { calibration } from "./temperature.js";
const [id, display] = process.argv.slice(2);
if (!Object.hasOwn(sides, id) || !/^\d{2,3}$/.test(display ?? ""))
  throw Error("Usage: node calibrate.js MEMBER CURRENT_DISPLAY_F");
const level = await connect(id, async (call) => {
  const status = await call("get_device_status");
  if (!status?.hasDevice || !status.isOnline || status.side !== sides[id])
    throw Error("Check device and member");
  const t = await call("get_temperature_settings");
  if (
    !powerState(t.currentState, t.currentLevel) ||
    !t.usesRealTemperatures ||
    !Number.isFinite(t.currentLevel)
  )
    throw Error("Cannot record a temperature while off or in dial view");
  return t.currentLevel;
});
const key = "temperatures-" + id;
const rows = (await load(key)) ?? [];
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
