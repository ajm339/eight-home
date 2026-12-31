import type { WakeRequest, WakeResult } from "../alarms/types.ts";
import type { calibration } from "../eight-sleep/temperature.ts";
export type Degrees = ReturnType<typeof calibration>;
export interface PowerChange {
  on?: boolean;
  level?: number;
}
export interface AlarmState {
  on: boolean;
  time?: string;
}
export interface BedState {
  online: boolean;
  side: string;
  on?: boolean;
  level?: number | null;
  alarm?: AlarmState;
}
export interface Provider {
  profiles: string[];
  degrees?: Record<string, Degrees>;
  recovery?: ((id: string) => Promise<void>) | null;
  read(id: string, includeAlarm?: boolean): Promise<BedState> | BedState;
  set(id: string, change: PowerChange): Promise<unknown> | unknown;
  alarm?(id: string, change: WakeRequest): Promise<WakeResult>;
}
export interface Execution {
  command: string;
  params?: {
    on?: boolean;
    temperature?: number;
    updateModeSettings?: Record<string, string>;
    updateToggleSettings?: Record<string, boolean>;
  };
  challenge?: { ack?: boolean };
}
export interface Command {
  devices: { id: string }[];
  execution: Execution[];
}
export interface HomeRequest {
  requestId: string;
  inputs: {
    intent: string;
    payload?: { devices?: { id: string }[]; commands?: Command[] };
  }[];
}
export interface State {
  online: boolean;
  on?: boolean;
  temperatureSetpointCelsius?: number;
  currentModeSettings?: Record<string, string>;
  currentToggleSettings?: Record<string, boolean>;
}
export interface CommandResult {
  ids: string[];
  status: "SUCCESS" | "ERROR";
  errorCode?: string;
  states?: State;
  challengeNeeded?: { type: "ackNeeded" };
}
export interface QueryResult extends State {
  status: "SUCCESS" | "OFFLINE" | "ERROR";
  errorCode?: string;
}
