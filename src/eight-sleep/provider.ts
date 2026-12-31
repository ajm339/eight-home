import { stopToday } from "../alarms/stop.ts";
import { calibration } from "./temperature.ts";
import { changeNext, readAlarm } from "../alarms/changes.ts";
import { connect, powerState } from "./client.ts";
import { ReconnectRequired } from "./oauth.ts";
import { load } from "../config/store.ts";
import type { Provider, Degrees } from "../google/types.ts";
import type { Guard, VerifiedRing } from "../alarms/types.ts";
import type { PodCall, Session, PodStatus } from "./types.ts";
import type { CalibrationPoint } from "./temperature.ts";
import { guardChanges } from "../alarms/guard.ts";
import { loadHousehold, type Household } from "../config/household.ts";
import {
  DeviceError,
  PodRateLimit,
  AlarmBusy,
  AlarmUnverified,
} from "../errors.ts";
interface Options {
  household?: Household;
  session?: Session;
  notify?: ((id: string) => Promise<boolean>) | null;
  credential?: (
    id: string,
  ) => Promise<{ access_token: string } | null | undefined>;
  guard?: Guard;
  readCalibration?: (id: string) => Promise<CalibrationPoint[] | undefined>;
}

export async function liveProvider({
  household = loadHousehold(),
  session = (id, run) => connect(household, id, run),
  notify = null,
  credential = load,
  guard = guardChanges(),
  readCalibration = load,
}: Options = {}): Promise<Provider> {
  const { sides } = household;
  const profiles: string[] = [];
  for (const id of Object.keys(sides)) {
    if ((await credential(id))?.access_token) profiles.push(id);
  }
  if (!profiles.length)
    throw Error("Connect at least one member before starting the service");
  const disconnected = new Set<string>();
  async function verified<T>(
    id: string,
    fn: (call: PodCall, info: PodStatus) => Promise<T>,
  ) {
    if (!profiles.includes(id)) throw new DeviceError("deviceNotFound");
    try {
      return await session(id, async (call) => {
        const info = await call("get_device_status");
        if (info.hasDevice !== true || info.side !== sides[id])
          throw new DeviceError("deviceNotReady");
        disconnected.delete(id);
        return fn(call, info);
      });
    } catch (error) {
      if (!(error instanceof ReconnectRequired)) throw error;
      disconnected.add(id);
      throw new DeviceError("authFailure");
    }
  }
  const confirmed = new Map<string, { ring: VerifiedRing; until: number }>();
  const throttled = new Map<string, number>();
  function checkLimit(id: string) {
    if ((throttled.get(id) ?? 0) > Date.now())
      throw new AlarmBusy("Pod rate limited");
  }
  const degrees: Record<string, Degrees> = {};
  for (const id of profiles)
    degrees[id] = calibration(await readCalibration("temperatures-" + id));
  return {
    profiles,
    recovery: notify
      ? async (id) => {
          if (!disconnected.has(id)) throw new DeviceError("deviceNotReady");
          if (!(await notify(id))) throw new DeviceError("deviceNotReady");
        }
      : null,
    degrees,
    async alarm(id, change) {
      if (!profiles.includes(id)) throw new DeviceError("deviceNotFound");
      try {
        const requestedAt = Date.now();
        checkLimit(id);
        return await guard(
          id,
          change.requestId,
          change.tomorrow ? "tomorrow-" + change.time : change.time,
          (expected) =>
            verified(id, async (call, info) => {
              if (info.away?.isAway !== false)
                throw new DeviceError("deviceNotReady");
              if (change.time === null) {
                if (info.isOnline !== true)
                  throw new DeviceError("deviceOffline");
                confirmed.delete(id);
                const stopped = await stopToday(call, requestedAt, expected);
                console.log("Wake stop", id, stopped.stop ?? "unchanged");
                return stopped;
              }
              const result = await changeNext(
                call,
                change.time,
                Date.now(),
                change.tomorrow,
                expected,
              );
              if (result.ring)
                confirmed.set(id, {
                  ring: result.ring,
                  until: Date.now() + 12000,
                });
              else confirmed.delete(id);
              return result;
            }),
        );
      } catch (error) {
        if (error instanceof PodRateLimit) throttled.set(id, error.until);
        if (error instanceof DeviceError) throw error;
        if (error instanceof PodRateLimit || error instanceof AlarmBusy) {
          console.warn("Wake change busy", id, error.message);
          throw new DeviceError("deviceBusy");
        }
        console.warn(
          "Wake change failed",
          id,
          error instanceof AlarmUnverified ? error.message : "not verified",
        );
        throw new DeviceError("transientError");
      }
    },
    read(id, includeAlarm = false) {
      return verified(id, async (call, info) => {
        if (!info.isOnline) return { side: info.side, online: false };
        const { currentState, currentLevel } = await call(
          "get_temperature_settings",
        );

        let alarm;
        if (includeAlarm && !((throttled.get(id) ?? 0) > Date.now())) {
          // Share the verified connection. A failed alarm read must not hide power.
          const last = confirmed.get(id);
          const snapshot = await readAlarm(
            call,
            last && last.until > Date.now() ? last.ring : undefined,
          ).catch((error) => {
            if (error instanceof PodRateLimit) throttled.set(id, error.until);
            return null;
          });
          if (Array.isArray(snapshot?.alarms)) {
            const next = snapshot.alarms.find(
              (a) => a.id === snapshot.next_alarm?.id,
            );
            const on =
              !!next?.enabled &&
              (next.one_time ||
                !snapshot.alarms.some((a) => a.enabled && a.skipping_next));
            alarm = { on, time: on ? next.time : undefined };
          }
        }
        return {
          ...(alarm ? { alarm } : {}),
          online: true,
          side: info.side,
          on: powerState(currentState, currentLevel),
          level: currentLevel,
        };
      });
    },
    set(id, params) {
      return verified(id, async (call, info) => {
        if (!info.isOnline) throw new DeviceError("deviceOffline");
        if (info.away?.isAway !== false)
          throw new DeviceError("deviceNotReady");
        if (params.on === true && params.level !== undefined) {
          if (!Number.isInteger(params.level) || Math.abs(params.level) > 10)
            throw new DeviceError("valueOutOfRange");
          return call("set_pod_power", { on: true, level: params.level });
        }
        if (typeof params.on === "boolean")
          return call("set_pod_power", { on: params.on });
        if (
          params.level !== undefined &&
          Number.isInteger(params.level) &&
          Math.abs(params.level) <= 10
        )
          return call("set_temperature", { level: params.level });
        throw new DeviceError("valueOutOfRange");
      });
    },
  };
}
