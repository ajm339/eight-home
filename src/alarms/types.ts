export interface WakeMethods {
  smart_wake: boolean;
  thermal?: { enabled: boolean; level: number };
  vibration?: { enabled: boolean; strength: string; pattern: string };
  sound?: { enabled: boolean; track: string; volume: number };
}
export interface Ring {
  id: string;
  time: string;
  next_ring: string;
}
export interface Alarm extends WakeMethods, Ring {
  enabled: boolean;
  one_time: boolean;
  repeat_days: string[];
  skipping_next?: boolean;
  snoozing?: boolean;
  ringing?: boolean;
}
export interface Snapshot {
  timezone: string;
  alarms: Alarm[];
  next_alarm?: Ring | null;
}
export interface VerifiedRing {
  key: string;
  at: number;
  time: string;
}
export interface WakeResult {
  online: boolean;
  on: boolean;
  ring?: VerifiedRing;
  unchanged?: boolean;
  stop?: "skipped" | "power-only";
}
export interface WakeRequest {
  requestId: string;
  time: string | null;
  tomorrow?: boolean;
}
export type AlarmEdit = {
  alarm_id: string;
  time?: string;
  enabled?: boolean;
  skip_next?: boolean;
};
export type AlarmCreate = WakeMethods & { time: string; enabled: boolean };
export type AlarmCall = {
  (tool: "list_alarms"): Promise<Snapshot>;
  (tool: "update_alarm", params: AlarmEdit): Promise<unknown>;
  (tool: "create_alarm", params: AlarmCreate): Promise<unknown>;
};
export interface Attempt {
  hash: string;
  time: string | null;
  at: number;
  retryAt?: number;
  result?: WakeResult;
}
export type Guard = (
  profile: string,
  requestId: string,
  time: string | null,
  run: (expected?: VerifiedRing) => Promise<WakeResult>,
) => Promise<WakeResult>;
