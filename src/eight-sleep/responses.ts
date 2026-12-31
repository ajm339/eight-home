// Validate the fields the bridge depends on before a provider response
// can influence member selection, power, or a subsequent alarm write.
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function ring(value: unknown) {
  return (
    record(value) &&
    typeof value.id === "string" &&
    !!value.id &&
    typeof value.time === "string" &&
    typeof value.next_ring === "string"
  );
}
function validAlarm(value: unknown) {
  if (
    !record(value) ||
    typeof value.id !== "string" ||
    typeof value.enabled !== "boolean"
  )
    return false;
  if (!value.enabled) return true;
  if (typeof value.one_time !== "boolean") return false;
  for (const field of ["skipping_next", "snoozing", "ringing"]) {
    if (value[field] != null && typeof value[field] !== "boolean") return false;
  }
  return value.skipping_next === true || ring(value);
}
export function validateRead(name: string, value: unknown): unknown {
  const invalid = () => {
    throw Error("Unexpected Pod response from " + name);
  };
  switch (name) {
    case "get_device_status":
      if (
        !record(value) ||
        typeof value.hasDevice !== "boolean" ||
        (value.hasDevice &&
          (typeof value.side !== "string" ||
            typeof value.isOnline !== "boolean"))
      )
        invalid();
      break;
    case "get_temperature_settings":
      if (
        !record(value) ||
        typeof value.currentState !== "string" ||
        (value.currentLevel !== null && !Number.isFinite(value.currentLevel))
      )
        invalid();
      break;
    case "list_alarms":
      if (
        !record(value) ||
        typeof value.timezone !== "string" ||
        !Array.isArray(value.alarms) ||
        !value.alarms.every(validAlarm) ||
        (value.next_alarm != null && !ring(value.next_alarm))
      )
        invalid();
      break;
  }
  return value;
}
