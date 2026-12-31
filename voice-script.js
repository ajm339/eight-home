import { names } from "./household.js";
import { load } from "./oauth.js";
import { pathToFileURL } from "node:url";

// Save only the selected templates in private configuration. Keep device
// names and power direction bound to the selected member and action.
const selections = await load("power-phrases");
function powerQueries(label, on, templates = ["bed"]) {
  const direction = on ? "on" : "off";
  const prefix = "Turn " + direction + " " + label;
  const options = {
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
  id,
  kind,
  room = "Bedroom",
  selected = selections?.[id],
) {
  if (!Object.hasOwn(names, id) || !room.trim())
    throw Error("Check member ID and room");
  const name = names[id],
    label = name + "'s";
  function block(phrases, device, action, value) {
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
  const result = script(id, kind, room);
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
