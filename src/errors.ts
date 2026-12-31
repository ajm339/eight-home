export class DeviceError extends Error {}
export class AlarmBusy extends Error {}
export class AlarmUnverified extends Error {}
// Keep provider response bodies out of logs. Retry-After may be seconds or an HTTP date.
export class PodRateLimit extends Error {
  readonly until: number;
  constructor(header?: string | null) {
    super("Pod rate limited");
    const now = Date.now();
    const until = /^\d+$/.test(header ?? "")
      ? now + Number(header) * 1000
      : Date.parse(header ?? "");
    this.until =
      Number.isSafeInteger(until) && until > now ? until : now + 60000;
  }
}
