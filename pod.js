import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { access, resource } from "./oauth.js";

import { sides } from "./household.js";
export { sides };
export function powerState(state, level) {
  if (state === "off") return false;
  if (state === "on") return true;
  if (
    typeof state === "string" &&
    /^(smart|manual|on)(:[a-z_]+)?$/.test(state) &&
    Number.isFinite(level) &&
    Math.abs(level) <= 10
  )
    return true;
  throw new Error("Unknown Pod power state");
}
export const allowed = [
  "get_device_status",
  "get_temperature_settings",
  "list_alarms",
  "set_pod_power",
  "set_temperature",
  "create_alarm",
  "update_alarm",
];
// Keep provider response bodies out of logs. Retry-After may be seconds or an HTTP date.
export class PodRateLimit extends Error {
  constructor(header) {
    super("Pod rate limited");
    const now = Date.now();
    const until = /^\d+$/.test(header)
      ? now + Number(header) * 1000
      : Date.parse(header ?? "");
    this.until =
      Number.isSafeInteger(until) && until > now ? until : now + 60000;
  }
}

export async function connect(profile, fn) {
  if (!Object.hasOwn(sides, profile)) throw Error("Unknown profile");
  return connectBearer(await access(profile), fn);
}
export async function connectBearer(bearer, fn) {
  const client = new Client({ name: "eight-home", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    async fetch(url, init) {
      const response = await fetch(url, init);
      if (response.status === 429) {
        await response.body?.cancel().catch(() => {});
        throw new PodRateLimit(response.headers.get("retry-after"));
      }
      return response;
    },
    requestInit: {
      headers: { Authorization: "Bearer " + bearer },
      redirect: "error",
    },
  });
  async function call(name, args = {}) {
    if (!allowed.includes(name)) throw Error("Unsupported Pod tool");
    const result = await client.callTool({ name, arguments: args }, undefined, {
      timeout: 5000,
    });
    if (result.isError) {
      if (
        result.content.some(
          (item) =>
            item.type === "text" &&
            /\b(rate[ _-]?limit(?:ed| exceeded|_exceeded)?|too many requests|429)\b/i.test(
              item.text,
            ),
        )
      )
        throw new PodRateLimit();
      throw Error("Pod rejected " + name);
    }
    if (result.structuredContent) return result.structuredContent;
    const content = result.content.find((item) => item.type === "text")?.text;
    try {
      return JSON.parse(content);
    } catch {
      throw Error("Unexpected Pod response from " + name);
    }
  }
  try {
    await client.connect(transport, { timeout: 8000 });
    return await fn(call, client);
  } finally {
    await client.close();
  }
}
