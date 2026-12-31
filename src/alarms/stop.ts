import { setTimeout as delay } from "node:timers/promises";
import { powerState } from "../eight-sleep/client.ts";
import type { PodCall } from "../eight-sleep/types.ts";
import { AlarmUnverified, PodRateLimit } from "../errors.ts";
import { readAlarm, skipToday } from "./changes.ts";
import type { Snapshot, VerifiedRing, WakeResult } from "./types.ts";

function active(snapshot: Snapshot) {
  return snapshot.alarms.some((a) => a.snoozing || a.ringing);
}

// A power write may have succeeded even if the response was lost.
// Retry only reads. Never toggle the bed or edit an alarm a second time.
async function powerOff(call: PodCall) {
  const power = async () => {
    const t = await call("get_temperature_settings");
    return powerState(t.currentState, t.currentLevel);
  };
  if (!(await power())) return false;
  try {
    await call("set_pod_power", { on: false });
  } catch (error) {
    if (error instanceof PodRateLimit) throw error;
  }
  for (const wait of [0, 200, 450, 900]) {
    if (wait) await delay(wait);
    if (!(await power())) return true;
  }
  throw new AlarmUnverified("Bed power off unverified");
}

// Eight Sleep has no dismiss operation. A powered-down side is observable,
// but the connector may not expose whether a physical vibration has stopped.
export async function stopToday(
  call: PodCall,
  requestedAt: number,
  expected?: VerifiedRing,
): Promise<WakeResult> {
  const before = await readAlarm(call, expected);
  const target = before.next_alarm;
  const skipped = active(before)
    ? undefined
    : await skipToday(call, before, requestedAt);
  const changedPower = await powerOff(call);
  const after = await call("list_alarms");
  if (active(after)) throw new AlarmUnverified("Snooze or ring still active");
  if (skipped) {
    const updated = after.alarms.find((a) => a.id === skipped.id);
    if (
      !updated ||
      (skipped.one_time
        ? updated.enabled
        : !updated.enabled || !updated.skipping_next) ||
      after.next_alarm?.next_ring === skipped.next_ring
    )
      throw new AlarmUnverified("Wake-up skip did not persist");
  } else if (
    target &&
    Date.parse(target.next_ring) > Date.now() &&
    !active(before)
  ) {
    // Preserve a future alarm and never claim that an imminent ring was skipped.
    const next = after.next_alarm;
    if (
      next?.id !== target.id ||
      next.next_ring !== target.next_ring ||
      !after.alarms.some(
        (a) => a.id === target.id && a.enabled && !a.skipping_next,
      )
    )
      throw new AlarmUnverified("Future wake-up changed");
    const date = new Intl.DateTimeFormat("sv-SE", {
      timeZone: before.timezone,
    });
    if (date.format(Date.parse(target.next_ring)) === date.format(Date.now()))
      throw new AlarmUnverified("Today's wake-up is still scheduled");
  }
  if (!changedPower && !skipped && !active(before))
    return { online: true, on: false, unchanged: true };
  return { online: true, on: false, stop: skipped ? "skipped" : "power-only" };
}
