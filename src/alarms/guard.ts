import { setTimeout as delay } from "node:timers/promises";
import type { Attempt, Guard, WakeResult } from "./types.ts";
import { load, save, digest } from "../config/store.ts";
import { AlarmBusy, PodRateLimit } from "../errors.ts";

// Serialize one fast follow-up per member before opening the Pod session.
// Never queue a skip or let a delayed request run in the background.
export function guardChanges(
  read: (key: string) => Promise<Attempt[] | undefined> = load,
  write: (key: string, v: Attempt[]) => Promise<void> = save,
): Guard {
  const pending = new Map<
    string,
    { time: string | null; done: Promise<WakeResult> }
  >();
  const perform: Guard = async (profile, requestId, time, run) => {
    const key = "wake-log-" + profile;
    const log = (await read(key)) || [];
    const hash = digest(requestId);
    const entry = log.find((x) => x.hash === hash);
    if (entry) {
      if (!entry.result || entry.time !== time)
        throw Error("Already attempted");
      return entry.result;
    }
    const recent = log[0];
    const fresh = recent && Date.now() - recent.at < 60000;
    if ((recent?.retryAt ?? 0) > Date.now())
      throw new AlarmBusy("Pod rate limited");
    if (fresh && !recent.result) throw new AlarmBusy("Unverified alarm change");
    if (fresh && recent.result?.on === false) {
      if (time === null) return { ...recent.result, unchanged: true };
      throw new AlarmBusy("Previous wake-up skipped");
    }
    // Persist before writing. A crash leaves an unverified reservation.
    const attempt: Attempt = { hash, time, at: Date.now() };
    const next = [attempt, ...log.slice(0, 99)];
    await write(key, next);
    try {
      attempt.result = await run(fresh ? recent.result?.ring : undefined);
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
  };
  const waiting = new Set<string>();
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
