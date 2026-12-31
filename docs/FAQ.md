# FAQ and troubleshooting

[Setup with screenshots](GOOGLE_HOME.md) · [Deployment and recovery](DEPLOY.md) · [Bed controls](BED.md)

| Symptom | Start here |
|---|---|
| Google says it worked | [Check the command log](#google-said-it-worked-but-the-alarm-didnt-move) · [Rapid corrections](#can-i-move-the-same-wake-up-twice) · [Two alarms](#why-did-it-change-a-schedule-or-create-two-alarms) |
| Missing devices or wrong account | [Old switches](#old-alarm-switches-are-offline) · [Two accounts](#i-can-control-both-sides-in-eight-sleep-why-sign-in-twice) · [Offline bed](#why-is-one-bed-offline-will-the-login-expire-tomorrow) |
| Setup stalled | [CSRF or password](#i-got-a-csrf-mismatch-or-an-invalid-password) · [Pairing code](#where-is-the-email-with-my-pairing-code) · [Draft label](#the-service-is-missing-or-has-a-test-label) · [Linking error](#linking-fails-or-the-page-returns-invalid_grant) |
| Unexpected behavior | [Voice commands](#google-says-the-scene-is-missing-or-ignores-my-phrase) · [Temperature](#why-does-a-temperature-change-turn-the-bed-on-or-round-the-number) |

## Google said it worked but the alarm didn't move

First check **tomorrow’s next ring** in Eight Sleep. A weekday entry can still show 5:45 AM when a one-time 7 AM alarm is correct. If Google says you already have an 8 AM alarm, check whether a separate phone or speaker alarm was created. Check both before deleting or skipping anything.

Look at the matching minute on the VPS. Use UTC for the log and the Pod’s local time for the wake-up.

```sh
ssh eight-home 'journalctl -u eight-home --since "10 minutes ago" --utc --no-pager' \
  | grep -E 'Home control|Home query|Wake change|action.devices'
```

| What you see | What to do |
|---|---|
| No matching command, or only SYNC and QUERY | No change reached this handler. Confirm the account and exact Bed name. Try “Set the wake time on Jo’s bed to 7 AM.” For a power script check the web execution log and activation switch. |
| A different member or multiple targets | Stop. Check the room, nickname, script targets and private side mapping before testing again. |
| `SetModes SUCCESS` | This can mean warmth or wake time. Check the matching next ring in Eight Sleep. Keep exact times and raw provider data out of shared logs. |
| `SetToggles SUCCESS` | The side is off. Check the matching **Wake stop** log for **skipped** or **power-only**. An ordinary bed power request logs **OnOff**. |
| `alreadyInState` | The time was already selected or the wake-up already skipped. No new change was needed. |
| `deviceBusy` | Let the current edit finish. After a skip or uncertain result, allow at least a minute. A provider rate limit can require longer. |
| `transientError` | The result is unconfirmed. Check for both the original and any one-time alarm before retrying. |
| `authFailure` | Reconnect only the affected sleeper. |
| `deviceNotReady` or `deviceOffline` | Check Pod power, connectivity, away mode and the assigned side. Confirm the account is still authorized. |

A speaker reply alone cannot establish what the Pod did. Google chooses the wording of [error messages](https://developers.home.google.com/cloud-to-cloud/intents/errors-exceptions). The server can answer only requests it receives.

## Can I move the same wake-up twice?

Yes. The earlier bridge blocked all edits within one minute. The current release lets you correct a verified time immediately. For example, change 8 AM to 7 AM, then back to 8 AM. Say the member and bed in both requests. Check for **two** commands and confirm the next ring. The pilot had a case where only the first request arrived.

The bridge checks the latest confirmed ring before a fast correction and verifies each change twice. It retries reads, never a timed-out write. [Eight Sleep’s connector limits](https://public-api.8slp.net/connectors#developers) allow 10 attempted changes in five minutes and 50 a day, including failures. A replacement can consume multiple changes. [Timing and error behavior](BED.md#alarm-verification)

## Why did it change a schedule or create two alarms?

The intended behavior is one occurrence. A repeating alarm keeps its normal time and skips its next ring only after a one-time replacement is verified. The bridge moves an existing one-time alarm in place. The app may show the repeat alongside the replacement. If you see two **active** rings for tomorrow, or a changed weekly pattern, stop retrying and check the date, skip marker and repeat days in Eight Sleep. A partial failure can leave both alarms enabled. Restore the intended schedule in Eight Sleep before another test.

“Turn off Jo’s bed” controls temperature. “Turn off the alarm on Jo’s bed” powers down that side and skips an upcoming ring only if it is today in the Pod time zone. The [connector](https://public-api.8slp.net/connectors#what-it-can-do) cannot directly dismiss an active alarm. If vibration continues or a snooze returns, dismiss it in Eight Sleep. To change the wake time, the next ring must be editable and scheduled for tomorrow. Choose a new time from 4:00 to 11:55 AM in five-minute steps. The bridge rejects ambiguous dates, conflicting alarms and active snoozes. After midnight, check the Pod’s local calendar.

## Old alarm switches are offline

1. Confirm the current release is running. In Google Home for web deactivate the old Eight Sleep wake and skip scripts. Keep the power routines.
2. Say **“Hey Google, sync my devices.”** Look for a new `action.devices.SYNC` in the server log. A QUERY returning `deviceNotFound` for a retired alarm ID means Google is still polling that ID.
3. Check [Home Graph Viewer](https://home-testsuite.webapps.google.com/devices) with the linked account and project ID. The pilot went from two beds plus two offline switches to just two beds after syncing. Reopen the phone app if Google’s stored list is correct.
4. If sync still fails, use **Linked services → Eight Sleep for Google Home → Reconnect account** and pair again if prompted. Unlinking removes every device from this service. Moving a stale switch to another room just hides it. [Google’s sync and reconnect instructions](https://support.google.com/googlehome/answer/9159862?hl=en)

An optional **Reconnect Email** switch serves a different purpose. Leave it alone if you enabled recovery alerts.

## I can control both sides in Eight Sleep. Why sign in twice?

The connector operates on the signed-in member’s own side. Two sleepers share a single Google service and each has a separate Eight Sleep authorization. Use the side labels in the app’s Pod picker. A member ID is stable across reconnects. The bridge rejects a duplicate account, wrong side or replacement identity. Never swap names to get around that check.

## I got a CSRF mismatch or an invalid password

Close stale sign-in tabs. Keep the terminal running, open the fresh local link on the same computer and start again with the correct account. Finish in that browser within five minutes of clicking sign-in. Use a separate browser profile or another browser for the other person. This fixed a sign-in problem in the pilot. Avoid switching browsers halfway through the redirect. If sign-in still fails in Eight Sleep itself, use the provider’s account recovery.

If the browser succeeded but the terminal says **Transfer unconfirmed**, check SSH and rerun `deploy/reconnect first` with the same member and SSH host. It can resume the pending approval before expiry. Wait for the service-active message. [Interrupted transfer details](DEPLOY.md#if-the-browser-succeeds-but-the-server-transfer-fails)

## Where is the email with my pairing code?

The default setup sends no email. Open linking on the phone and run `deploy/pair` privately. The latest SSH code works once for 15 minutes. `deploy/pair --copy` replaces the clipboard. An optional **Email me a code** button appears only with [email configuration](DEPLOY.md#optional-pairing-by-email). An emailed code lasts ten minutes and belongs to the same linking screen. A new request replaces the previous email code.

## Why is one bed offline? Will the login expire tomorrow?

Check the Pod in the Eight Sleep app and confirm the service reports the right number of profiles. The pilot used short-lived access tokens with automatic renewal. The observed one-hour access token and roughly 59-day refresh window are examples. Revocation or extended inactivity can require another sign-in.

Run `deploy/reconnect second` for the affected ID from the trusted computer. Verify the side, then sync. Keep the working member and Google link intact. Optional [email recovery](DEPLOY.md#email-recovery-for-a-disconnected-member) requires prior setup and a local helper on the trusted computer. An email link opened only on a phone cannot complete that flow.

## The service is missing or has a [test] label

Check the Google account on both the phone and Developer Console. Save the Cloud-to-cloud draft, then search **Works with Google** for the integration name. Google may mark a draft with **[test]**. Leave it out of the name you enter. Changing the icon or relinking does not publish the service. Sharing the source lets another household run its own instance.

## Linking fails or the page returns invalid_grant

Start from Google Home. A bare visit to `/authorize` lacks the required Google parameters. Verify the project ID used by `src/cli/setup.ts`, fixed client ID `eight-home`, private client secret, exact HTTPS URLs and Caddy routing. Check that `GET /health` succeeds and `POST /fulfillment` without authorization returns 401. Do not paste callback URLs or tokens into issues. A rejected Eight Sleep token refresh is a separate problem that calls for member reconnect.

## Google says the scene is missing or ignores my phrase

Disable legacy wake-time scenes and routines. Sync devices, then use the named Bed’s wake time. “My alarm” can target Google’s own alarm and does not identify a sleeper to the bridge. For power synonyms check the correct home, device autocomplete, both action targets and **Validate → Save → Activate**. Clicking the play icon can run both power actions. Test one spoken starter at a time. [Editor screenshots](GOOGLE_HOME.md#6-add-power-phrases-on-the-web)

## Why does a temperature change turn the bed on or round the number?

A temperature request starts the selected side if needed. Eight Sleep accepts whole levels from −10 to +10. Degree settings are approximations. Use `npm run convert -- 80 F`, `npm run convert -- 26.5 C` or `npm run convert -- -3 level` to check the mapping. For example, a 108°F alarm can have a fractional level. Only a newly created one-time copy rounds that setting. [Calibration instructions](DEPLOY.md#temperatures)
