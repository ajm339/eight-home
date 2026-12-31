import { createBridge, type GoogleConfig, type Grant } from "./bridge.ts";
import { loadHousehold } from "./config/household.ts";
import { load, save, digest, same } from "./config/store.ts";
import { emailPairing, type EmailConfig } from "./pairing/email.ts";
import type { Provider } from "./google/types.ts";

const household = loadHousehold();
const { sides } = household;
const config = await load<GoogleConfig>("google");
if (!config) throw Error("Run npm run setup -- PROJECT_ID first");
const mode = process.env.EIGHT_MODE;
if (!["live", "simulation"].includes(mode ?? ""))
  throw Error("Select EIGHT_MODE explicitly");
const data = Object.fromEntries(
  Object.entries(sides).map(([id, side]) => [
    id,
    { side, online: true, on: true, level: 0 },
  ]),
);
const emailConfig = await load<EmailConfig>("email");
const email = emailPairing(emailConfig);
const provider: Provider =
  mode === "live"
    ? await (
        await import("./eight-sleep/provider.ts")
      ).liveProvider({
        household,
        notify:
          emailConfig?.recoveryAlerts === true && email ? email.notify : null,
      })
    : {
        profiles: Object.keys(data),
        read: (id) => ({ ...data[id] }),
        set: (id, change) => Object.assign(data[id], change),
      };
let redeeming = false;
const server = createBridge({
  ...config,
  household,
  email,
  provider,
  readGrant: () => load<Grant>("grant"),
  writeGrant: (g) => save("grant", g),
  async redeem(key) {
    if (!key || redeeming) return false;
    redeeming = true;
    try {
      const pair = await load<{ expires: number; hash: string }>("pair");
      if (!pair || pair.expires <= Date.now() || !same(pair.hash, digest(key)))
        return false;
      await save("pair", null);
      return true;
    } finally {
      redeeming = false;
    }
  },
});
// A simulation can request an ephemeral loopback port for integration tests.
const port =
  mode === "simulation" && process.env.EIGHT_PORT === "0" ? 0 : 49383;
server.listen(port, "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string")
    console.log(
      "Listening on loopback",
      mode,
      provider.profiles.length,
      "profiles, port",
      address.port,
    );
});
