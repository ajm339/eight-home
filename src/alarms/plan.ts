// This planner emits local operations. Bind them to the account's actual
// tool schemas only after verifying one-time and skip-next semantics.
export function planWake({
  alarms,
  now,
  replacement,
}: {
  alarms: {
    id: string;
    enabled: boolean;
    skipped?: boolean;
    next: number;
    recurring?: boolean;
  }[];
  now: number;
  replacement?: number;
}) {
  const upcoming = alarms
    .filter(
      (a) => a.enabled && !a.skipped && Number.isFinite(a.next) && a.next > now,
    )
    .sort((a, b) => a.next - b.next);
  const first = upcoming[0];
  if (!first?.id || upcoming[1]?.next === first.next)
    throw Error("No unambiguous next wake-up");
  if (typeof first.recurring !== "boolean") throw Error("Unknown recurrence");
  const cancel = {
    op: first.recurring ? "skipNext" : "disableOneTime",
    id: first.id,
    expectedNext: first.next,
  };
  if (replacement === undefined) return [cancel];
  // The caller resolves local date, clock time and time zone. No second
  // daily occurrence may silently become the target.
  if (
    !Number.isFinite(replacement) ||
    replacement <= now ||
    replacement >= upcoming[1]?.next
  )
    throw Error("Invalid replacement time");
  if (replacement === first.next) return [];
  if (!first.recurring)
    return [
      {
        op: "moveOneTime",
        id: first.id,
        expectedNext: first.next,
        at: replacement,
      },
    ];
  return [
    { op: "createOneTime", copyFrom: first.id, at: replacement },
    { op: "verifyOneTime", at: replacement },
    cancel,
  ];
}
