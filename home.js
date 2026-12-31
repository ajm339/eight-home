import { writableLevel } from "./temperature.js";
import {
  wakeMode,
  alarmToggle,
  parseAlarm,
  alarmStates,
} from "./clock-device.js";
import { sides } from "./pod.js";
import { names } from "./household.js";
export { names };
const levels = Array.from({ length: 21 }, (_, i) => i - 10);
const ids = Object.keys(names);
export const temperatures = levels.map((level) => ({
  setting_name: "level_" + level,
  setting_values: [
    {
      lang: "en",
      setting_synonym:
        level === 0
          ? ["neutral", "zero"]
          : level < 0
            ? ["minus " + -level, "cool " + -level]
            : ["plus " + level, "warm " + level],
    },
  ],
}));
function bed(id, degrees, alarms) {
  const name = names[id];
  return {
    id,
    type: "action.devices.types.BED",
    traits: [
      "action.devices.traits.OnOff",
      "action.devices.traits.Modes",
      ...(alarms ? ["action.devices.traits.Toggles"] : []),
      ...(degrees ? ["action.devices.traits.TemperatureControl"] : []),
    ],
    name: {
      name: name + "'s Bed",
      nicknames: [
        name + "'s side",
        name + "'s side of bed",
        name + "'s side of the bed",
        name + " bed",
        name + "'s Eight Sleep",
        name + " Eight Sleep",
        name + "'s Eight Sleep bed",
        name + "'s bed temperature",
        name + "'s bed temp",
        sides[id] + " side of the bed",
      ],
    },
    roomHint: "Bedroom",
    willReportState: false,
    attributes: {
      ...degrees?.attributes,
      ...(alarms ? { availableToggles: [alarmToggle] } : {}),
      availableModes: [
        {
          name: "warmth",
          name_values: [
            {
              lang: "en",
              name_synonym: ["warmth", "temperature level", "comfort level"],
            },
          ],
          ordered: true,
          settings: temperatures,
        },
        ...(alarms ? [wakeMode] : []),
      ],
    },
  };
}
export class DeviceError extends Error {}
function states(data, degrees) {
  if (data.online === false) return { online: false };
  if (data.online !== true || typeof data.on !== "boolean")
    throw new DeviceError("deviceNotReady");
  const alarm = alarmStates(data.alarm);
  if (!data.on || !Number.isFinite(data.level) || Math.abs(data.level) > 10)
    return { online: true, on: data.on, ...alarm };
  return {
    online: true,
    on: data.on,
    ...(degrees
      ? { temperatureSetpointCelsius: degrees.setpoint(data.level) }
      : {}),
    ...alarm,
    currentModeSettings: {
      ...alarm.currentModeSettings,
      warmth: "level_" + writableLevel(data.level),
    },
  };
}
function decode(execution, degrees) {
  if (execution?.length !== 1) throw new DeviceError("functionNotSupported");
  const [{ command, params }] = execution;
  if (
    command === "action.devices.commands.OnOff" &&
    typeof params?.on === "boolean"
  )
    return { on: params.on };
  if (command === "action.devices.commands.SetTemperature" && degrees) {
    const level = degrees.levelForCelsius(params?.temperature);
    if (level === undefined) throw new DeviceError("valueOutOfRange");
    return { level };
  }
  if (command === "action.devices.commands.SetModes") {
    const updates = params?.updateModeSettings || {};
    const level = levels.find((v) => "level_" + v === updates.warmth);
    if (level === undefined || Object.keys(updates).length !== 1)
      throw new DeviceError("valueOutOfRange");
    return { level };
  }
  throw new DeviceError("functionNotSupported");
}
function problem(error) {
  return error instanceof DeviceError ? error.message : "deviceNotReady";
}
export function fulfillment(provider, agentUserId, now = Date.now) {
  const exposed = ids.filter((id) => provider.profiles.includes(id));
  const recovery = new Map(
    provider.recovery ? exposed.map((id) => [id + "-reconnect", id]) : [],
  );
  async function read(id, includeAlarm = false) {
    if (!exposed.includes(id)) throw new DeviceError("deviceNotFound");
    const data = await provider.read(id, includeAlarm);
    if (data.side !== sides[id]) throw new DeviceError("deviceNotReady");
    return data;
  }
  async function execute(id, execution, requestId) {
    if (recovery.has(id)) {
      const [step] = execution;
      if (
        execution.length !== 1 ||
        step.command !== "action.devices.commands.OnOff" ||
        step.params?.on !== true
      )
        throw new DeviceError("functionNotSupported");
      if (step.challenge?.ack !== true)
        return {
          ids: [id],
          status: "ERROR",
          errorCode: "challengeNeeded",
          challengeNeeded: { type: "ackNeeded" },
        };
      await provider.recovery(recovery.get(id));
      return {
        ids: [id],
        status: "SUCCESS",
        states: { online: true, on: false },
      };
    }
    if (!exposed.includes(id)) throw new DeviceError("deviceNotFound");
    const change = parseAlarm(execution);
    if (change) {
      if (!provider.alarm) throw new DeviceError("functionNotSupported");
      // The result's on bit belongs to the alarm, never to bed power.
      const outcome = await provider.alarm(id, { requestId, ...change });
      if (outcome?.unchanged) throw new DeviceError("alreadyInState");
      if (
        outcome?.online !== true ||
        outcome.on !== (change.time !== null) ||
        (change.time !== null && outcome.ring?.time !== change.time)
      )
        throw new DeviceError("transientError");
      return {
        ids: [id],
        status: "SUCCESS",
        states: {
          online: true,
          ...alarmStates({ on: outcome.on, time: outcome.ring?.time }),
        },
      };
    }
    const target = decode(execution, provider.degrees?.[id]);
    const before = await read(id);
    if (!states(before).online) throw new DeviceError("deviceOffline");
    if (target.level !== undefined && !before.on) target.on = true;
    const matches = (data) =>
      Object.entries(target).every(([k, v]) => data[k] === v);
    let after = before;
    if (!matches(before)) {
      await provider.set(id, target);
      after = await read(id);
    }
    if (!matches(after) || !after.online)
      throw new DeviceError("deviceNotReady");
    return {
      ids: [id],
      status: "SUCCESS",
      states: states(after, provider.degrees?.[id]),
    };
  }
  // Google often polls every five seconds. Share only successful QUERY
  // results for two polls. Executions always do their own live readbacks.
  const queries = new Map();
  async function query(id) {
    if (recovery.has(id)) return { online: true, on: false, status: "SUCCESS" };
    if (!exposed.includes(id)) throw new DeviceError("deviceNotFound");
    const cached = queries.get(id);
    if (cached && cached.until > now()) return cached.value;
    const value = (async () => {
      const data = states(
        await read(id, !!provider.alarm),
        provider.degrees?.[id],
      );
      return { ...data, status: data.online ? "SUCCESS" : "OFFLINE" };
    })();
    queries.set(id, { until: now() + 12000, value });
    let online = false;
    try {
      const data = await value;
      online = data.online;
      return data;
    } finally {
      if (!online && queries.get(id)?.value === value) queries.delete(id);
    }
  }
  const results = new Map();
  async function handle({ requestId, inputs }) {
    if (typeof requestId !== "string" || !requestId || inputs?.length !== 1)
      throw Error("Invalid request");
    const [{ intent, payload }] = inputs;
    if (intent === "action.devices.DISCONNECT") return null;
    if (intent === "action.devices.SYNC")
      return {
        requestId,
        payload: {
          agentUserId,
          devices: [
            ...Array.from(recovery, ([id, member]) => ({
              id,
              type: "action.devices.types.SWITCH",
              traits: ["action.devices.traits.OnOff"],
              name: { name: names[member] + "'s Eight Sleep Reconnect Email" },
              willReportState: false,
            })),
            ...exposed.map((id) =>
              bed(id, provider.degrees?.[id], !!provider.alarm),
            ),
          ],
        },
      };
    if (intent === "action.devices.QUERY") {
      const pairs = await Promise.all(
        payload.devices.map(async ({ id }) => {
          try {
            return [id, await query(id)];
          } catch (e) {
            return [
              id,
              { online: false, status: "ERROR", errorCode: problem(e) },
            ];
          }
        }),
      );
      return { requestId, payload: { devices: Object.fromEntries(pairs) } };
    }
    if (intent !== "action.devices.EXECUTE") throw Error("Unsupported intent");
    const commands = [];
    for (const { devices, execution } of payload.commands)
      for (const { id } of devices) {
        try {
          if (payload.commands.length !== 1 || devices.length !== 1)
            throw new DeviceError("functionNotSupported");
          queries.delete(id);
          try {
            commands.push(await execute(id, execution, requestId));
          } finally {
            queries.delete(id);
          }
        } catch (e) {
          commands.push({ ids: [id], status: "ERROR", errorCode: problem(e) });
        }
      }
    return { requestId, payload: { commands } };
  }
  return (request) => {
    if (request.inputs?.[0]?.intent !== "action.devices.EXECUTE")
      return handle(request);
    const commands = request.inputs[0].payload?.commands;
    const first = commands?.[0];
    const confirmed =
      commands?.length === 1 &&
      first?.devices?.length === 1 &&
      recovery.has(first.devices[0].id) &&
      first.execution?.[0]?.challenge?.ack === true;
    const key = JSON.stringify([request.requestId, confirmed]);
    if (!results.has(key)) {
      if (results.size >= 128) results.delete(results.keys().next().value);
      results.set(key, {
        signature: JSON.stringify(request.inputs),
        result: handle(request),
      });
    }
    const entry = results.get(key);
    if (entry.signature !== JSON.stringify(request.inputs))
      throw Error("Conflicting duplicate");
    return entry.result;
  };
}
