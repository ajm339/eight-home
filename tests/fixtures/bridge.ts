import { fulfillment as createHandler } from "../../src/google/fulfillment.ts";
import type {
  HomeRequest,
  CommandResult,
  QueryResult,
} from "../../src/google/types.ts";
import type { bed } from "../../src/google/bed.ts";
import type { PodCall } from "../../src/eight-sleep/types.ts";
import type { AlarmEdit, AlarmCreate } from "../../src/alarms/types.ts";

// Fixtures supply partial tool implementations, including deliberately malformed responses.
export type MockArgs = Partial<AlarmEdit & AlarmCreate & { on: boolean }>;
export function mockPod(
  call: (name: string, params: MockArgs) => Promise<unknown>,
) {
  return call as PodCall;
}

type Bed = ReturnType<typeof bed>;
type Query = QueryResult & { currentModeSettings: Record<string, string> };
type Command = CommandResult & { states: Query };
// Tests assert individual intent payloads. Select the expected branch from the request.
type Payload<I> = I extends "action.devices.SYNC"
  ? { devices: Bed[] }
  : I extends "action.devices.QUERY"
    ? { devices: Record<string, Query> }
    : { commands: Command[] };
export function fulfillment(...args: Parameters<typeof createHandler>) {
  const handle = createHandler(...args);
  return async function <const I extends string>(
    request: HomeRequest & { inputs: { intent: I }[] },
  ) {
    const result = await handle(request);
    if (!result) throw Error("Unexpected disconnect");
    return {
      requestId: result.requestId,
      payload: result.payload as Payload<I>,
    };
  };
}
