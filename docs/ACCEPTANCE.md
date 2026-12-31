# Check your installation

[Illustrated setup](GOOGLE_HOME.md) · [Troubleshooting](FAQ.md) · [Protocol examples](BED.md)

Use one linked Google Home service and your actual devices. Jo and Sam below are fictional. Keep your observations, names and screenshots private. Plan a safe test window with both sleepers. Check the original settings, the next ring and any skip flags first. Have a backup alarm. Do not test a change you cannot restore.

## Before testing voice commands

1. Run `npm run check`. These tests use simulated devices.
2. Confirm HTTPS health, unauthenticated rejection and a live profile for each authorized member. Verify the linked account and correct home on the phone.
3. Say “Hey Google, sync my devices.” Verify the device list contains one Bed per enrolled member. The optional reconnect switches have a separate purpose.
4. Compare each assigned side with the Eight Sleep app. Keep any test changes to one named side at a time. Everyday device controls should work with the setup computer turned off.

## Voice checks

Use wording appropriate to your own household. For each request, check the speaker response, the matching server command, the result in Eight Sleep and the other side. Restore changes after each test unless they were intended. A status query alone does not establish a change.

| Request | Expected Google command | Verify in Eight Sleep |
|---|---|---|
| Turn on Jo’s side of the bed | OnOff | Only Jo’s side turns on. Try off and check again. |
| Set Sam’s bed to 80 degrees Fahrenheit | SetTemperature | Sam’s side starts if off, at the nearest supported level. |
| Set Jo’s bed warmth to minus two | SetModes | Jo’s side shows level −2. Verify Fahrenheit and Celsius translations separately. |
| Set the wake time on Jo’s bed to 7 AM | SetModes | Tomorrow’s next ring moves. Repeats keep their original time and methods. Only a new one-time copy can round a fractional thermal level. |
| Set the wake time on Jo’s bed to 8 AM | SetModes | A rapid correction produces a second request and updates the same one-time ring. No duplicate alarms. |
| Turn off the alarm on Sam’s bed | SetToggles | Only the selected side powers down. An upcoming ring today is skipped. Future repeats stay intact. Restore the intended wake-up in the app. |

For a ringing alarm use the same phrase, then check for stopped vibration and no resumed snooze. Confirm the following ring and the other side in Eight Sleep. Record physical behavior separately from the power readback.

Do not assume “my alarm” identifies an Eight Sleep member. See [the command log guide](FAQ.md#google-said-it-worked-but-the-alarm-didnt-move) if Google creates a speaker alarm or acknowledges something that did not happen.

## Recovery and regression checks

- After a planned restart, verify the linked household and each account using live status reads.
- Use disposable credentials or the test fixtures for expiry, rejected renewal, wrong-side enrollment and duplicate accounts. Never revoke a household grant just to test recovery.
- Check that duplicate request IDs cannot repeat writes. Test delayed reads, failed updates, rate limits, interrupted transfers and conflicting targets in isolation.
- Report automated checks, web configuration, actual spoken tests and remaining limitations separately. Remove names, times, project IDs and account information from public reports.
