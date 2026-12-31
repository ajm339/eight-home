# Working on Eight Sleep for Google Home

This repository runs a private, single-household Cloud-to-cloud bridge. Treat each checkout and VPS as a separate installation. Never reuse the pilot’s accounts, host, project, tokens or speaker names as defaults.

## Start here

1. Read [README.md](README.md) and [the contributor guide](CONTRIBUTING.md) for supported behavior. For setup follow [the illustrated Google walkthrough](docs/GOOGLE_HOME.md) and [DEPLOY.md](docs/DEPLOY.md) together. For a problem, start with [the FAQ](docs/FAQ.md) and [BED.md](docs/BED.md).
2. Check the working tree, target branch, installed version, Google project, host and existing link before changes. Preserve local edits, private configuration and active routines. For a documentation-only task, leave production and live alarms untouched.
3. Use Node 24. Run `npm ci --ignore-scripts` and `npm run check` from the checkout. Use [tests/fixtures/context.ts](tests/fixtures/context.ts) for isolated tests. Never use a real grant in a test. Use a separate `EIGHT_HOME_DIR` for local work. The simulation provider covers power and warmth only.

## Installing for a household

- Resolve only missing details with the owner. Confirm the Google account and home, member names and sides as displayed in the Pod picker, hostname, provider, region and budget. Get approval before purchases, agreements, account changes or live tests beyond the requested scope.
- Create or reuse one project and one Bed integration. Record the project ID before `src/cli/setup.ts`. Follow [the installation commands](docs/DEPLOY.md#install) on a dedicated VPS. Use the fresh installer only for new hosts. Use [the staged update process](docs/DEPLOY.md#recovery-and-updates) on an existing instance.
- Start from [.env.example](.env.example). Place the real .env file in the [private config directory](docs/CONFIGURATION.md). Each member uses a unique stable ID, distinct account and verified side. Run `deploy/reconnect MEMBER_ID` from a trusted local checkout, one member at a time. Let the owner complete sign-in. Verify the CLI confirms installation and service health.
- Have the owner transfer the OAuth client secret privately. Never capture passwords, tokens, codes, callbacks, personalized URLs, household files, raw responses or alarm IDs in chat, commits or screenshots. Use `deploy/pair --copy` only with permission to replace the local clipboard. Otherwise let the owner run `deploy/pair` privately. Email is opt-in.
- Verify health, unauthenticated rejection, the phone link and a fresh SYNC. Confirm one BED per member in Home Graph. Optional recovery switches are separate. No unlink is needed for a normal device refresh.
- If power synonyms are requested, generate one script per member with `node src/cli/voice-script.ts MEMBER_ID power "ROOM"`. Verify both autocomplete targets and existing custom phrases. Validate, save, check activation and reopen. Do not run both power actions as a smoke test. Keep alarms on each bed.

## Code paths and invariants

| Area | Files | Preserve |
|---|---|---|
| Household identity | `src/config/household.ts`, `src/cli/enroll.ts`, `src/eight-sleep/provider.ts` | Validate the connected member and side before writes. Reject mixed or ambiguous targets. |
| Google protocol | `src/server.ts`, `src/bridge.ts`, `src/google/fulfillment.ts`, `src/google/wake-controls.ts` | Stable bed IDs, fresh reads around EXECUTE, replay protection and per-device errors. |
| Device controls | `src/eight-sleep/client.ts`, `src/eight-sleep/temperature.ts`, `src/eight-sleep/provider.ts` | Device-only permission, explicit tool list, no sleep data or Autopilot changes. Setting a temperature starts only the selected side. |
| Wake-ups | `src/alarms/plan.ts`, `src/alarms/changes.ts`, `src/alarms/stop.ts` | Wake time targets tomorrow. Alarm stop targets today and powers off that side. Bed-off alone never edits alarms. Verify a replacement before skipping a repeat. Retry reads only. Preserve request IDs, per-member ordering and throttling. |
| Sign-in and recovery | `src/eight-sleep/oauth.ts`, `src/cli/login.ts`, `deploy/reconnect`, `src/cli/recovery-helper.ts` | One refresh owner, local callbacks, side verification, resumable transfers, opt-in email. Never refresh a production grant from a copy. |

## Verification and handoff

Use [ACCEPTANCE.md](docs/ACCEPTANCE.md). Test the intended member, wrong member, stale reads, duplicates, provider errors and restart behavior when relevant. Before live changes agree on a safe window and restoration plan. Check both sides afterward. A skip can remove the only wake-up. Avoid any live skip without an agreed recovery path.

Report the commit, tests, deployed version if changed, observed Google command, Eight Sleep readback and any remaining unverified steps separately. QUERY reads state. EXECUTE is the change request. A Google acknowledgement without a matching command cannot establish a Pod change.

Keep [the illustrated guide](docs/GOOGLE_HOME.md), [FAQ](docs/FAQ.md), README and agent instructions consistent with behavior changes. Check every relative link and image. Keep screenshots cropped to public controls and use fictional examples.
