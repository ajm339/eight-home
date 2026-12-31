import type {
  Alarm,
  WakeMethods,
  Snapshot,
  VerifiedRing,
  AlarmEdit,
  AlarmCall,
  WakeResult,
} from "./types.ts";
import { setTimeout as delay } from "node:timers/promises";
import { PodRateLimit, AlarmUnverified } from "../errors.ts";
import { writableLevel } from "../eight-sleep/temperature.ts";
import { isDeepStrictEqual } from "node:util";
import { planWake } from "./plan.ts";
import { digest } from "../config/store.ts";

function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new Error(msg);
}
function methods(a: Alarm): WakeMethods {
  const m: WakeMethods = { smart_wake: a.smart_wake };
  if (a.thermal?.enabled) {
    const { level } = a.thermal;
    check(level != null, "Incomplete alarm method");
    m.thermal = { enabled: true, level };
  }
  if (a.vibration?.enabled) {
    const { strength, pattern } = a.vibration;
    check(strength != null && pattern != null, "Incomplete alarm method");
    m.vibration = { enabled: true, strength, pattern };
  }
  if (a.sound?.enabled) {
    const { track, volume } = a.sound;
    check(track != null && volume != null, "Incomplete alarm method");
    m.sound = { enabled: true, track, volume };
  }
  check(
    typeof m.smart_wake === "boolean" && Object.keys(m).length > 1,
    "Incomplete alarm",
  );
  return m;
}
function when(iso: string) {
  check(
    typeof iso === "string" && /(Z|[+-]\d\d:\d\d)$/.test(iso),
    "Offset required",
  );
  const ms = Date.parse(iso);
  check(Number.isFinite(ms), "Invalid ring date");
  return ms;
}
// A one-time alarm only accepts a local clock time. Its next occurrence
// must be on the intended date and unique across daylight-saving changes.
function localTarget(
  zone: string,
  next: number,
  time: string,
  now: number,
  tomorrow: boolean,
) {
  check(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time), "Invalid wake time");
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const day = fmt.format(next).slice(0, 10);
  if (tomorrow) {
    const today = fmt.format(now).slice(0, 10);
    const expected = new Date(Date.parse(today + "T00:00:00Z") + 86400000)
      .toISOString()
      .slice(0, 10);
    check(day === expected, "Next alarm is not tomorrow in the Pod timezone");
  }
  const matches: [string, number][] = [];
  for (
    let i = Math.floor(now / 60000) * 60000 + 60000;
    i <= now + 50 * 3600000;
    i += 60000
  ) {
    const local = fmt.format(i);
    if (local.endsWith(" " + time)) matches.push([local.slice(0, 10), i]);
  }
  check(
    matches[0]?.[0] === day && matches[1]?.[0] !== day,
    "One-time alarm cannot target that date unambiguously",
  );
  return matches[0][1];
}
function choose(snapshot: Snapshot, now: number) {
  const target = snapshot.next_alarm;
  check(target?.id && snapshot.timezone, "No next alarm");
  const alarm = snapshot.alarms.find((a) => a.id === target.id);
  check(
    alarm?.enabled &&
      !alarm.skipping_next &&
      !alarm.snoozing &&
      typeof alarm.one_time === "boolean",
    "Not editable",
  );
  check(
    target.time === alarm.time &&
      when(target.next_ring) === when(alarm.next_ring),
    "Inconsistent next ring",
  );
  const alarms = snapshot.alarms
    .filter((a) => a.enabled && !a.skipping_next)
    .map((a) => ({
      id: a.id,
      enabled: true,
      recurring: !a.one_time,
      next: when(a.next_ring),
    }));
  const targetOp = planWake({ alarms, now })[0];
  check("id" in targetOp && targetOp.id === alarm.id, "Changed next alarm");
  return { alarm, alarms, next: when(alarm.next_ring) };
}
function unchanged(a: Alarm, b: Alarm | undefined): b is Alarm {
  return (
    b?.id === a.id &&
    b.time === a.time &&
    isDeepStrictEqual(b.repeat_days, a.repeat_days) &&
    isDeepStrictEqual(methods(b), methods(a))
  );
}

// Acknowledgement and visibility can arrive separately. Retry reads only.
// Stop immediately on throttling. Never use a stale read to plan a second edit.
async function observe(
  read: () => Promise<Snapshot>,
  matches: (s: Snapshot) => boolean,
  failure?: string,
  confirmations = 1,
) {
  let consecutive = 0;
  let snapshot;
  const waits = [0, 200, 450, 900];
  for (const wait of waits) {
    if (wait) await delay(wait);
    try {
      snapshot = await read();
    } catch (error) {
      consecutive = 0;
      if (error instanceof PodRateLimit || wait === waits.at(-1)) throw error;
      continue;
    }
    consecutive = matches(snapshot) ? consecutive + 1 : 0;
    if (consecutive >= confirmations) return snapshot;
  }
  if (failure) throw new AlarmUnverified(failure);
  check(snapshot, "Missing alarm snapshot");
  return snapshot;
}

export async function readAlarm(call: AlarmCall, expected?: VerifiedRing) {
  const read = () => call("list_alarms");
  if (!expected) return read();
  return observe(
    read,
    (s) => {
      const next = s.alarms.find((a) => a.id === s.next_alarm?.id);
      return (
        !!next?.enabled &&
        !next.skipping_next &&
        !next.snoozing &&
        s.next_alarm?.time === expected.time &&
        digest(next.id) === expected.key &&
        next.time === expected.time &&
        Date.parse(next.next_ring) === expected.at &&
        Date.parse(s.next_alarm.next_ring) === expected.at
      );
    },
    "Previous wake-up not visible",
  );
}

// Only edit a future ring on the Pod's current calendar date. Inside the
// transport timeout a repeating alarm could advance while skip_next is in flight.
export async function skipToday(
  call: AlarmCall,
  before: Snapshot,
  requestedAt: number,
) {
  if (!before.timezone) throw new AlarmUnverified("Missing Pod timezone");
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: before.timezone });
  const now = Date.now();
  const target = before.next_alarm;
  if (!target) return;
  const at = when(target.next_ring);
  if (date.format(requestedAt) !== date.format(now))
    throw new AlarmUnverified("Pod date changed during request");
  if (at <= now + 10000 || date.format(at) !== date.format(now)) return;
  const original = before.alarms.find((a) => a.id === target.id);
  check(original, "Missing alarm");
  const result = await changeFromSnapshot(call, before, null, now, false);
  return result.unchanged ? undefined : original;
}

export async function changeNext(
  call: AlarmCall,
  time: string | null,
  now = Date.now(),
  tomorrow = false,
  expected?: VerifiedRing,
): Promise<WakeResult> {
  const before = await readAlarm(call, expected);
  return changeFromSnapshot(call, before, time, now, tomorrow);
}
async function changeFromSnapshot(
  call: AlarmCall,
  before: Snapshot,
  time: string | null,
  now: number,
  tomorrow: boolean,
): Promise<WakeResult> {
  const read = () => call("list_alarms");
  // An update can succeed even if its response is lost. Reconcile by ID.
  async function update(args: AlarmEdit) {
    try {
      await call("update_alarm", args);
    } catch (error) {
      if (error instanceof PodRateLimit) throw error;
    }
  }
  const upcomingOneTime = before.alarms.some(
    (a) => a.id === before.next_alarm?.id && a.enabled && a.one_time,
  );
  if (
    !upcomingOneTime &&
    before.alarms.some((a) => a.enabled && a.skipping_next)
  ) {
    if (time === null) return { online: true, on: false, unchanged: true };
    throw Error("A repeating wake-up is already skipped");
  }
  const { alarm: a, alarms, next } = choose(before, now);
  const replacement =
    time === null
      ? undefined
      : localTarget(before.timezone, next, time, now, tomorrow);
  const ops = planWake({ alarms, now, replacement });
  const verified = (id: string) => {
    check(replacement !== undefined && time !== null, "Missing replacement");
    return {
      online: true,
      on: true,
      ring: { key: digest(id), at: replacement, time },
    };
  };
  if (!ops.length) {
    const result = verified(a.id);
    await readAlarm(call, result.ring);
    return { ...result, unchanged: true };
  }
  const getOriginal = (s: Snapshot) => s.alarms.find((b) => b.id === a.id);
  const cancel = () =>
    update({
      alarm_id: a.id,
      ...(a.one_time ? { enabled: false } : { skip_next: true }),
    });
  function skipped(s: Snapshot) {
    const b = getOriginal(s);
    return (
      unchanged(a, b) &&
      (a.one_time ? !b.enabled : b.enabled && b.skipping_next === true) &&
      s.next_alarm?.next_ring !== a.next_ring
    );
  }
  if (time === null) {
    await cancel();
    await observe(read, skipped, "Skip unverified", 2);
    return { online: true, on: false };
  }
  const wake = methods(a);
  const rightTime = (b: Alarm | undefined): b is Alarm =>
    b?.one_time === true &&
    b.enabled &&
    !b.skipping_next &&
    !b.snoozing &&
    b.time === time &&
    Date.parse(b.next_ring) === replacement &&
    isDeepStrictEqual(methods(b), wake);
  if (a.one_time) {
    await update({ alarm_id: a.id, time });
    await observe(
      read,
      (s) =>
        rightTime(getOriginal(s)) &&
        s.next_alarm?.id === a.id &&
        s.next_alarm.time === time &&
        Date.parse(s.next_alarm.next_ring) === replacement,
      "Move unverified",
      2,
    );
    return verified(a.id);
  }
  if (wake.thermal) wake.thermal.level = writableLevel(wake.thermal.level);
  await call("create_alarm", { time, enabled: true, ...wake });
  const additions = (s: Snapshot) =>
    s.alarms.filter((b) => !before.alarms.some((o) => o.id === b.id));
  const staged = await observe(
    read,
    (s) => {
      const added = additions(s);
      return added.length === 1 && rightTime(added[0]);
    },
    "Replacement not verified, original preserved",
  );
  const added = additions(staged);
  const original = getOriginal(staged);
  check(
    unchanged(a, original) &&
      original.enabled &&
      !original.skipping_next &&
      original.next_ring === a.next_ring,
    "Original changed",
  );
  await cancel();
  const complete = (s: Snapshot) =>
    skipped(s) &&
    s.next_alarm?.id === added[0].id &&
    s.next_alarm.time === time &&
    Date.parse(s.next_alarm.next_ring) === replacement &&
    rightTime(s.alarms.find((b) => b.id === added[0].id));
  const final = await observe(read, complete);
  if (!skipped(final)) {
    const still = getOriginal(final);
    const copy = final.alarms.find((b) => b.id === added[0].id);
    if (
      unchanged(a, still) &&
      still.enabled &&
      !still.skipping_next &&
      still.next_ring === a.next_ring &&
      rightTime(copy)
    ) {
      await update({ alarm_id: copy.id, enabled: false });
      await observe(
        read,
        (reconciled) =>
          reconciled.alarms.find((b) => b.id === copy.id)?.enabled === false &&
          unchanged(a, getOriginal(reconciled)) &&
          getOriginal(reconciled)?.enabled === true &&
          !getOriginal(reconciled)?.skipping_next &&
          reconciled.next_alarm?.id === a.id &&
          reconciled.next_alarm.next_ring === a.next_ring,
        "Recheck both alarms in Eight Sleep",
      );
    }
    throw Error("Original skip failed");
  }
  check(complete(final), "Final alarm readback failed");
  await delay(200);
  await observe(read, complete, "Replacement did not persist");
  return verified(added[0].id);
}
