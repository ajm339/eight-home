import { loadHousehold } from "../config/household.ts";
import { connectBearer } from "../eight-sleep/client.ts";
import { save, load, digest } from "../config/store.ts";
import { accountId } from "../eight-sleep/oauth.ts";

import { pathToFileURL } from "node:url";

import type { Token, PodCall, PodStatus } from "../eight-sleep/types.ts";
class Rejected extends Error {}
export async function enroll(
  id: string,
  token: Token,
  session: (
    bearer: string,
    fn: (call: PodCall) => Promise<PodStatus>,
  ) => Promise<PodStatus> = connectBearer,
  store: (key: string, token: Token) => Promise<void> = save,
  read: (key: string) => Promise<Token | undefined> = load,
) {
  const { sides } = loadHousehold();
  if (!Object.hasOwn(sides, id)) throw Error("Unknown profile");
  const scopes = new Set(token?.scope?.split(" "));
  if (
    !token?.access_token ||
    !token.refresh_token ||
    !Number.isFinite(token.expires) ||
    token.expires <= Date.now() ||
    !scopes.has("read_device") ||
    !scopes.has("write_device") ||
    scopes.has("read_sleep")
  )
    throw new Rejected("Reconnect with device read and control permissions");
  const identity = accountId(token);
  for (const member of Object.keys(sides)) {
    const previous = await read(member);
    if (!previous) continue;
    if (member === id && accountId(previous) !== identity)
      throw new Rejected("Reconnect the original Eight Sleep account");
    if (member !== id && accountId(previous) === identity)
      throw new Rejected("This account already belongs to another member");
  }
  const device = await session(token.access_token, (call) =>
    call("get_device_status"),
  );
  if (!device?.hasDevice || device.side !== sides[id])
    throw new Rejected(
      "Wrong bed side. The existing connection was preserved.",
    );
  await store(id, token);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  let body = "";
  for await (const chunk of process.stdin) {
    body += chunk;
    if (body.length > 32768) throw Error("Oversized credential");
  }
  try {
    const id = process.argv[2];
    const { sides } = loadHousehold();
    if (!Object.hasOwn(sides, id)) throw Error("Unknown member");
    const receipt = digest(body);
    const previous = await load<Token>(id);
    // An interrupted SSH reply can follow a successful installation. Never
    // overwrite a subsequently rotated refresh token with the submitted copy.
    if (previous?.handoffReceipt !== receipt) {
      await enroll(id, { ...JSON.parse(body), handoffReceipt: receipt });
    }
    console.log("Verified member and installed credentials.");
  } catch (error) {
    console.error(
      "Could not verify account, device permissions and side. Original connection retained.",
    );
    process.exitCode = error instanceof Rejected ? 42 : 1;
  }
}
