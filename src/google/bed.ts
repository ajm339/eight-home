import type { Degrees } from "./types.ts";
import type { Household } from "../config/household.ts";
import { wakeMode, alarmToggle } from "./wake-controls.ts";
export const levels = Array.from({ length: 21 }, (_, i) => i - 10);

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
export function bed(
  { names, room, sides }: Household,
  id: string,
  degrees: Degrees | undefined,
  alarms: boolean,
) {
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
    roomHint: room,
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
