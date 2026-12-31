import { loadHousehold } from "../config/household.ts";
import { load } from "../config/store.ts";

import { pathToFileURL } from "node:url";

// Save only the selected templates in private configuration. Keep device
// names and power direction bound to the selected member and action.
interface Selection {
  on?: string[];
  off?: string[];
}

function powerQueries(
  label: string,
  on: boolean,
  templates: string[] = ["bed"],
) {
  const direction = on ? "on" : "off";
  const prefix = "Turn " + direction + " " + label;
  const options: Record<string, string> = {
    bed: prefix + " bed",
    side: prefix + " side of bed",
    sideThe: prefix + " side of the bed",
    eightSleep: prefix + " Eight Sleep",
    eightSleepEnd: "Turn " + label + " Eight Sleep " + direction,
  };
  if (
    !Array.isArray(templates) ||
    !templates.length ||
    new Set(templates).size !== templates.length ||
    templates.some(
      (key) => typeof key !== "string" || !Object.hasOwn(options, key),
    )
  )
    throw Error("Check selected power phrases");
  return templates.map((key) => options[key]);
}

// Produce one Google Home script at a time. Use the exact device name
// from Google's autocomplete when a household has renamed a device.
export function script(
  id: string,
  kind: string,
  room?: string,
  selected?: Selection,
) {
  const { names, room: defaultRoom } = loadHousehold();
  room ??= defaultRoom;
  if (!Object.hasOwn(names, id) || !room.trim())
    throw Error("Check member ID and room");
  const name = names[id],
    label = name + "'s";
  function block(
    phrases: string[],
    device: string,
    action: string,
    value: { on: boolean },
  ) {
    return {
      starters: phrases.map((query) => ({
        type: "assistant.event.OkGoogle",
        eventData: "query",
        is: query,
      })),
      actions: [
        { type: "device.command." + action, devices: device, ...value },
      ],
    };
  }
  let title, automations;
  if (kind === "power") {
    if (selected !== undefined && (!selected?.on || !selected?.off))
      throw Error("Select both on and off phrases");
    title = label + " Eight Sleep bed power";
    automations = [true, false].map((on) =>
      block(
        powerQueries(label, on, selected?.[on ? "on" : "off"]),
        label + " side - " + room,
        "OnOff",
        { on },
      ),
    );
  } else
    throw Error(
      "Only power uses a script. Use the bed's wake time and alarm controls directly.",
    );
  return {
    metadata: {
      name: title,
      description: "Eight Sleep controls for " + name + " only.",
    },
    automations,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [id, kind, room] = process.argv.slice(2);
  const selections = await load<Record<string, Selection>>("power-phrases");
  const result = script(id, kind, room, selections?.[id]);
  const yaml = [
    "metadata:",
    "  name: " + JSON.stringify(result.metadata.name),
    "  description: " + JSON.stringify(result.metadata.description),
    "automations:",
  ];
  for (const { starters, actions } of result.automations) {
    yaml.push("  - starters:");
    for (const starter of starters)
      yaml.push(
        "      - type: " + starter.type,
        "        eventData: query",
        "        is: " + JSON.stringify(starter.is),
      );
    yaml.push("    actions:");
    for (const { type, ...fields } of actions) {
      yaml.push("      - type: " + type);
      for (const [k, v] of Object.entries(fields))
        yaml.push("        " + k + ": " + JSON.stringify(v));
    }
  }
  console.log(yaml.join("\n"));
}
