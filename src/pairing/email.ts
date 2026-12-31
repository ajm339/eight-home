import { randomInt, timingSafeEqual } from "node:crypto";
import { digest, nonce } from "../config/store.ts";

// Single-household service. The browser never gets to specify a recipient.
// OTPs live in this process only and are bound to a single linking request.
export interface EmailConfig {
  from: string;
  to: string;
  apiKey: string;
  recoveryAlerts?: boolean;
}
interface MailOptions {
  send?: (
    url: string,
    init: RequestInit & { body: string },
  ) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;
  clock?: () => number;
}
export function emailPairing(
  config?: EmailConfig | null,
  { send = fetch, clock = Date.now }: MailOptions = {},
) {
  if (!config) return null;
  const { from, to, apiKey } = config;
  if (
    ![from, to].every(
      (v) =>
        typeof v === "string" &&
        /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(v),
    ) ||
    !apiKey
  )
    throw Error("Invalid email pairing configuration");
  const alerted = new Map<string, number>();
  let window: number[] = [],
    pending:
      | {
          hash: string;
          flow: string;
          salt: string;
          expires: number;
          tries: number;
        }
      | undefined,
    active = false;
  return {
    async notify(id: string) {
      if (config.recoveryAlerts !== true || !/^[a-z]{2,24}$/.test(id))
        return false;
      const now = clock();
      if (now - (alerted.get(id) ?? -Infinity) < 600000) return false;
      alerted.set(id, now);
      const result = await send("https://api.resend.com/emails", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(7000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey,
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject: "Reconnect Eight Sleep for Google Home",
          text:
            "Reconnect Eight Sleep for " +
            id +
            " on the trusted computer running the eight-home recovery helper. Open this address on that computer, check the member and sign in to Eight Sleep. Leave Google Home linked.\n\nhttp://127.0.0.1:49381/recover/" +
            id +
            "\n\nThe link opens the local helper only. It will not work on another device. If the helper is stopped, ask your coding agent to start npm run recovery in the eight-home checkout. Never email credentials or paste them into chat.",
        }),
      });
      if (!result.ok) alerted.delete(id);
      return result.ok;
    },
    async issue(flow: string): Promise<"limited" | "unavailable" | "sent"> {
      const now = clock();
      window = window.filter((time) => time > now - 3600000);
      if (
        active ||
        window.length >= 4 ||
        now - (window.at(-1) ?? -Infinity) < 60000
      )
        return "limited";
      active = true;
      window.push(now);
      const code = String(randomInt(100000000)).padStart(8, "0");
      const salt = nonce();
      try {
        const response = await send("https://api.resend.com/emails", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(7000),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + apiKey,
          },
          body: JSON.stringify({
            from,
            to: [to],
            subject: "Your Google Home pairing code",
            text:
              "Use " +
              code +
              " in the Google Home linking screen you just opened. The code expires in 10 minutes. Linking gives your Google Home household access to the connected bed controls. If you did not start this request, ignore it and do not share this code.",
          }),
        });
        if (!response.ok || !((await response.json()) as { id?: string }).id)
          return "unavailable";
        pending = {
          hash: digest(salt + code),
          flow,
          salt,
          expires: now + 600000,
          tries: 5,
        };
        return "sent";
      } catch {
        return "unavailable";
      } finally {
        active = false;
      }
    },
    verify(flow: string, code: string) {
      if (
        !pending ||
        pending.flow !== flow ||
        pending.expires <= clock() ||
        pending.tries <= 0
      )
        return false;
      pending.tries--;
      if (
        !timingSafeEqual(
          Buffer.from(pending.hash),
          Buffer.from(digest(pending.salt + code)),
        )
      )
        return false;
      pending = undefined;
      return true;
    },
    reset() {
      pending = undefined;
    },
  };
}
