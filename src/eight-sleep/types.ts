import type { AlarmCall, Snapshot } from "../alarms/types.ts";
export interface PodStatus {
  hasDevice: boolean;
  side: string;
  isOnline: boolean;
  away?: { isAway: boolean };
}
export interface Temperature {
  currentState: string;
  currentLevel: number | null;
  usesRealTemperatures?: boolean;
}
export type PodCall = AlarmCall & {
  (
    tool: "get_device_status" | "get_temperature_settings" | "list_alarms",
  ): Promise<PodStatus | Temperature | Snapshot>;
  (tool: "get_device_status"): Promise<PodStatus>;
  (tool: "get_temperature_settings"): Promise<Temperature>;
  (
    tool: "set_pod_power",
    args: { on: boolean; level?: number },
  ): Promise<unknown>;
  (tool: "set_temperature", args: { level: number }): Promise<unknown>;
};
export type Session = <T>(
  profile: string,
  run: (call: PodCall) => Promise<T>,
) => Promise<T>;
export interface Token {
  access_token: string;
  refresh_token?: string;
  expires: number;
  scope?: string;
  user_id?: string;
  userId?: string;
  handoffReceipt?: string;
}
