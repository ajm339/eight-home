# Eight Sleep for Google Home

@AGENTS.md

Use [AGENTS.md](AGENTS.md) as the shared operating instructions. If your client does not load imports, read that file directly before working.

## Choose the task

- **New household** — Start with [the illustrated walkthrough](docs/GOOGLE_HOME.md#1-create-the-project). Get the project ID, then follow [VPS installation](docs/DEPLOY.md#install). Resume at [console configuration](docs/GOOGLE_HOME.md#3-configure-cloud-to-cloud). Coach the owner through sign-in and phone pairing without exposing credentials. One Google link covers one or two individually authorized sleepers.
- **Voice or alarm issue** — Start with [troubleshooting](docs/FAQ.md). Compare the request time with `journalctl -u eight-home`, then verify the next ring in Eight Sleep. A successful QUERY only reads state. Check for the correct member’s EXECUTE before investigating the alarm code. Keep wake time and alarm stop on the Bed. Verify a stop separately from ordinary bed-off and check the Pod-local calendar date. Only power synonyms use [web scripts](docs/GOOGLE_HOME.md#6-add-power-phrases-on-the-web).
- **One member disconnected** — Follow [member recovery](docs/DEPLOY.md#recovery-and-updates). Use `deploy/reconnect MEMBER_ID` from the trusted computer. Preserve the other account and Google Home link.
- **Code change** — Use Node 24, `npm ci --ignore-scripts` and `npm run check`. Keep test credentials isolated. Treat automated results, deployed health and [real spoken acceptance](docs/ACCEPTANCE.md) as separate checks. Never change a real alarm to validate a documentation change.

Finish with a short report of what changed, what was verified, and anything that still requires the owner’s phone, voice or consent.
