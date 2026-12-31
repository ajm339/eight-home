import { connect, allowed, sides } from "./pod.js";
import { access, load, save } from "./oauth.js";
const profile = process.argv[2];
if (!Object.hasOwn(sides, profile))
  throw Error("Run npm run probe -- MEMBER_ID");
if (!(await load(profile))) {
  console.error("Connect " + profile + " first.");
  process.exit(1);
}
if (process.argv.includes("--refresh")) {
  await access(profile, true);
  console.log("Refresh succeeded");
}
await connect(profile, async (call, client) => {
  let cursor,
    tools = [];
  do {
    const page = await client.listTools({ cursor });
    tools.push(...page.tools.filter((t) => allowed.includes(t.name)));
    cursor = page.nextCursor;
  } while (cursor);
  console.log("Device tools:", tools.map((t) => t.name).join(", "));
  await save("schema-" + profile, tools);
  for (const name of [
    "get_device_status",
    "get_temperature_settings",
    "list_alarms",
  ]) {
    const data = await call(name);
    console.log(name, Object.keys(data));
    await save("probe-" + profile + "-" + name, data);
    if (name === "get_device_status") {
      const side = data.side ?? data.bedSide ?? data.bed_side;
      if (typeof side !== "string" || side.toLowerCase() !== sides[profile])
        throw Error("Verify linked side before continuing");
      console.log("Verified", profile, side);
    }
  }
});
