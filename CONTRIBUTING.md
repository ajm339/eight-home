# Contributing

Use Node 24 and npm. Node runs the TypeScript source directly. Keep syntax compatible with type stripping. No build output is needed on a server.

```sh
npm ci --ignore-scripts
npm run check
```

The check runs strict type checking for source and tests, Prettier and the Node test suite. Use `npm run format` to apply formatting. Run a single test file with `node --test tests/config.test.ts`. [Test fixtures](tests/fixtures) use temporary directories, synthetic households and fake grants. Never test against a real bed in CI.

## Where to make changes

| Path | Responsibility |
| --- | --- |
| [src/server.ts](src/server.ts) | Start the process, select simulation or live mode and open the loopback listener. |
| [src/bridge.ts](src/bridge.ts) | Google account linking, HTTP routes and grant checks. |
| [src/config](src/config) | Household validation, environment settings and private storage. |
| [src/google](src/google) | Bed discovery, traits, command decoding and Google replies. |
| [src/eight-sleep](src/eight-sleep) | Device authorization, MCP transport, member checks and dial conversion. |
| [src/alarms](src/alarms) | Plan, serialize and verify changes to a single occurrence. |
| [src/pairing](src/pairing) | Linking screen and optional email codes. |
| [src/cli](src/cli) | Setup, enrollment, recovery and voice script tools. |
| [deploy](deploy) | VPS installer, pairing scripts, Caddy and systemd. |
| [docs](docs) | Illustrated setup, acceptance criteria and troubleshooting. |

## Try a local simulation

Use a clean shell with no member overrides. This subshell isolates the generated credentials and removes the temporary directory on exit. It uses a fictional household, with simulated power and warmth only.

```sh
(
  set -eu
  export EIGHT_HOME_DIR="$(mktemp -d)"
  trap 'rm -rf -- "$EIGHT_HOME_DIR"' EXIT
  cp .env.example "$EIGHT_HOME_DIR/.env"
  npm run setup -- example-home
  EIGHT_MODE=simulation npm start
)
```

In a second terminal, run `curl -fsS http://127.0.0.1:49383/health`. Stop the simulation with Ctrl+C. Keep the listener local.

## Before opening a pull request

- Add a regression test and update the relevant guide. Keep examples fictional and redact screenshots and metadata. Review the staged diff for personal data.
- Preserve member and side checks, request deduplication and readback after writes. A timeout is never permission to repeat an alarm edit.
- Record automated results separately from [physical acceptance checks](docs/ACCEPTANCE.md). Never alter a household’s wake-up to test a contribution.
- Follow [SECURITY.md](SECURITY.md) for private reports.
