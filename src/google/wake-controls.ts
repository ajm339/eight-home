// Both controls live on the member's BED. Never use the bed's OnOff for an alarm.
import type { Execution, AlarmState, State } from "./types.ts";
const times = new Map<string, string>();
for (let minutes = 4 * 60; minutes < 12 * 60; minutes += 5) {
  const h = Math.floor(minutes / 60);
  const m = String(minutes % 60).padStart(2, "0");
  const value = String(h).padStart(2, "0") + ":" + m;
  times.set("wake_" + value.replace(":", ""), value);
}
const names = (...name_synonym: string[]) => [{ lang: "en", name_synonym }];
export const wakeMode = {
  name: "wake_time",
  name_values: names(
    "wake time",
    "wake up time",
    "alarm time",
    "morning alarm time",
    "tomorrow wake time",
  ),
  settings: Array.from(times, ([setting_name, value]) => {
    const t = value.replace(/^0/, "");
    const aliases = [t + " AM"];
    if (t.endsWith(":00")) aliases.push(t.slice(0, -3) + " AM");
    return {
      setting_name,
      setting_values: [{ lang: "en", setting_synonym: aliases }],
    };
  }),
};
export const alarmToggle = {
  name: "alarm",
  name_values: names(
    "alarm",
    "next alarm",
    "bed alarm",
    "morning alarm",
    "Eight Sleep alarm",
  ),
};

export function parseAlarm(execution: Execution[]) {
  if (execution?.length !== 1) return null;
  const [{ command, params }] = execution;
  if (command === "action.devices.commands.SetModes") {
    const updates = params?.updateModeSettings;
    if (
      updates &&
      Object.keys(updates).length === 1 &&
      times.has(updates.wake_time)
    )
      return { time: times.get(updates.wake_time)!, tomorrow: true };
  }
  if (command === "action.devices.commands.SetToggles") {
    const updates = params?.updateToggleSettings;
    if (updates && Object.keys(updates).length === 1 && updates.alarm === false)
      return { time: null };
  }
  return null;
}

export function alarmStates(alarm?: AlarmState): Partial<State> {
  if (typeof alarm?.on !== "boolean") return {};
  const key = "wake_" + alarm.time?.replace(":", "");
  return {
    currentToggleSettings: { alarm: alarm.on },
    ...(alarm.on && times.has(key)
      ? { currentModeSettings: { wake_time: key } }
      : {}),
  };
}
