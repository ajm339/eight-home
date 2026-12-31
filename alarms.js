import { setTimeout as delay } from "node:timers/promises";
import { PodRateLimit } from "./pod.js";
import { writableLevel } from "./temperature.js";
import { isDeepStrictEqual } from "node:util";
import { planWake } from "./wake.js";
import { load, save, digest } from "./oauth.js";

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}
function methods(a) {
  const m = { smart_wake: a.smart_wake };
  for (const [k, fields] of Object.entries({
    thermal: ["level"],
    vibration: ["strength", "pattern"],
    sound: ["track", "volume"],
  })) {
    const v = a[k];
    if (!v?.enabled) continue;
    check(
      fields.every((f) => v[f] != null),
      "Incomplete alarm method",
    );
    m[k] = {
      enabled: true,
      ...Object.fromEntries(fields.map((f) => [f, v[f]])),
    };
  }
  check(
    typeof m.smart_wake === "boolean" && Object.keys(m).length > 1,
    "Incomplete alarm",
  );
  return m;
}
function when(iso) {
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
function localTarget(zone, next, time, now, tomorrow) {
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
  const matches = [];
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
function choose(snapshot, now) {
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
  check(planWake({ alarms, now })[0].id === alarm.id, "Changed next alarm");
  return { alarm, alarms, next: when(alarm.next_ring) };
}
function unchanged(a, b) {
  return (
    b?.id === a.id &&
    b.time === a.time &&
    isDeepStrictEqual(b.repeat_days, a.repeat_days) &&
    isDeepStrictEqual(methods(b), methods(a))
  );
}
export class AlarmBusy extends Error {}
export class AlarmUnverified extends Error {}

// Acknowledgement and visibility can arrive separately. Retry reads only.
// Stop immediately on throttling. Never use a stale read to plan a second edit.
async function observe(read, matches, failure, confirmations = 1) {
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
  return snapshot;
}

export async function readAlarm(call, expected) {
  const read = () => call("list_alarms");
  if (!expected) return read();
  return observe(
    read,
    (s) => {
      const next = s.alarms.find((a) => a.id === s.next_alarm?.id);
      return (
        next?.enabled &&
        !next.skipping_next &&
        !next.snoozing &&
        s.next_alarm.time === expected.time &&
        digest(next.id) === expected.key &&
        next.time === expected.time &&
        Date.parse(next.next_ring) === expected.at &&
        Date.parse(s.next_alarm.next_ring) === expected.at
      );
    },
    "Previous wake-up not visible",
  );
}

export async function changeNext(
  call,
  time,
  now = Date.now(),
  tomorrow = false,
  expected,
) {
  const read = () => call("list_alarms");
  const before = await readAlarm(call, expected);
  // An update can succeed even if its response is lost. Reconcile by ID.
  async function update(args) {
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
  const verified = (id) => ({
    online: true,
    on: true,
    ring: { key: digest(id), at: replacement, time },
  });
  if (!ops.length) {
    const result = verified(a.id);
    await readAlarm(call, result.ring);
    return { ...result, unchanged: true };
  }
  const getOriginal = (s) => s.alarms.find((b) => b.id === a.id);
  const cancel = () =>
    update({
      alarm_id: a.id,
      ...(a.one_time ? { enabled: false } : { skip_next: true }),
    });
  function skipped(s) {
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
  const rightTime = (b) =>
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
  const additions = (s) =>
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
  const complete = (s) =>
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
          getOriginal(reconciled).enabled &&
          !getOriginal(reconciled).skipping_next &&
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

// Serialize one fast follow-up per member before opening the Pod session.
// Never queue a skip or let a delayed request run in the background.
export function guardChanges(read = load, write = save) {
  const pending = new Map();
  async function perform(profile, requestId, time, run) {
    const key = "wake-log-" + profile;
    const log = (await read(key)) || [];
    const hash = digest(requestId);
    const entry = log.find((x) => x.hash === hash);
    if (entry) {
      check(entry.result && entry.time === time, "Already attempted");
      return entry.result;
    }
    const recent = log[0];
    const fresh = recent && Date.now() - recent.at < 60000;
    if (recent?.retryAt > Date.now()) throw new AlarmBusy("Pod rate limited");
    if (fresh && !recent.result) throw new AlarmBusy("Unverified alarm change");
    if (fresh && !recent.result.on) {
      if (time === null) return { ...recent.result, unchanged: true };
      throw new AlarmBusy("Previous wake-up skipped");
    }
    // Persist before writing. A crash leaves an unverified reservation.
    const attempt = { hash, time, at: Date.now() };
    const next = [attempt, ...log.slice(0, 99)];
    await write(key, next);
    try {
      attempt.result = await run(fresh ? recent.result.ring : undefined);
    } catch (error) {
      // Even a short throttle can interrupt a multi-step replacement.
      if (error instanceof PodRateLimit) attempt.retryAt = error.until;
      attempt.at = Date.now();
      await write(key, next);
      throw error;
    }
    attempt.at = Date.now();
    await write(key, next);
    return attempt.result;
  }
  const waiting = new Set();
  return async function guard(profile, requestId, time, run) {
    const previous = pending.get(profile);
    if (
      waiting.has(profile) ||
      (previous && (time === null || previous.time === null))
    )
      throw new AlarmBusy("Alarm change in progress");
    if (previous) {
      waiting.add(profile);
      const timer = new AbortController();
      try {
        const timeout = delay(2000, null, { signal: timer.signal }).then(() => {
          throw new AlarmBusy("Alarm change still pending");
        });
        await Promise.race([previous.done, timeout]);
      } finally {
        timer.abort();
        waiting.delete(profile);
      }
    }
    const done = perform(profile, requestId, time, run);
    pending.set(profile, { time, done });
    try {
      return await done;
    } finally {
      pending.delete(profile);
    }
  };
}
