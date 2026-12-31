// Estimated dial curve from Eight Sleep's published temperature bands.
// https://help.eightsleep.com/en_us/can-i-see-what-the-temperature-is-in-degrees-in-my-app-B1cCYLCpT
// 108 F -> 9.3 is an observed Pod 4 value. This is a dial setpoint,
// never a claim about the temperature measured on the bed.
export interface CalibrationPoint {
  f: number;
  level: number;
}
const curve = [
  [55, -10],
  [65, -7],
  [71, -5],
  [75, -3],
  [79, -1],
  [81, 0],
  [84, 1],
  [87, 2],
  [90, 3],
  [93, 4],
  [96, 5],
  [99, 6],
  [102, 7],
  [105, 8],
  [108, 9.3],
  [110, 10],
];
const defaultRows = curve.map(([f, level]) => ({ f, level }));
const c = (f: number) => ((f - 32) * 5) / 9;
export function writableLevel(level: number) {
  if (!Number.isFinite(level) || Math.abs(level) > 10)
    throw RangeError("Invalid dial level");
  // Resolve exact ties toward neutral.
  return Math.sign(level) * Math.ceil(Math.abs(level) - 0.5) || 0;
}
export function calibration(pairs: CalibrationPoint[] = []) {
  if (!Array.isArray(pairs)) throw Error("Invalid temperature calibration");
  const known = pairs.toSorted((a, b) => a.f - b.f);
  for (const [i, { f, level }] of known.entries()) {
    if (
      !Number.isInteger(f) ||
      f < 55 ||
      f > 110 ||
      !Number.isFinite(level) ||
      Math.abs(level) > 10 ||
      (i && (known[i - 1].f >= f || known[i - 1].level >= level))
    )
      throw Error("Invalid temperature calibration");
  }
  const rows = [
    ...known,
    ...defaultRows.filter((p) =>
      known.every((k) => (p.f - k.f) * (p.level - k.level) > 0),
    ),
  ].sort((a, b) => a.f - b.f);
  function convert(value: number, unit: string) {
    if (!Number.isFinite(value))
      throw RangeError("Expected numeric temperature");
    if (unit === "level") return writableLevel(value);
    if (!["F", "C"].includes(unit)) throw RangeError("Unknown unit");
    const f = unit === "F" ? value : (value * 9) / 5 + 32;
    if (f < 54.55 || f > 110.45) throw RangeError("Outside Pod range");
    // A half-Celsius Google transport step can shift a whole °F target by 0.45°F.
    const target = Math.round(f);
    const hi = rows.findIndex((r) => r.f >= target);
    if (hi < 0) return writableLevel(rows.at(-1)!.level);
    if (!hi || rows[hi].f === target) return writableLevel(rows[hi].level);
    const lo = rows[hi - 1],
      up = rows[hi];
    return writableLevel(
      lo.level + ((target - lo.f) * (up.level - lo.level)) / (up.f - lo.f),
    );
  }
  return {
    attributes: {
      temperatureUnitForUX: "F",
      commandOnlyTemperatureControl: false,
      temperatureStepCelsius: 1.5,
      temperatureRange: {
        minThresholdCelsius: c(55),
        maxThresholdCelsius: c(110),
      },
    },
    // Infer the dial setpoint only. No ambient sensor value is available.
    setpoint(level: number) {
      writableLevel(level);
      const hi = rows.findIndex((r) => r.level >= level);
      if (hi < 0) return c(rows.at(-1)!.f);
      if (hi === 0 || rows[hi].level === level) return c(rows[hi].f);
      const lo = rows[hi - 1],
        up = rows[hi];
      return c(
        lo.f + ((level - lo.level) * (up.f - lo.f)) / (up.level - lo.level),
      );
    },
    convert,
    levelForCelsius(value: unknown) {
      if (typeof value !== "number") return undefined;
      try {
        return convert(value, "C");
      } catch {
        return undefined;
      }
    },
  };
}
