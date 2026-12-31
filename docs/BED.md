# Google Home bed controls

Google lists [Modes and Scene for beds](https://developers.home.google.com/cloud-to-cloud/guides/bed). Modes is required where applicable. Scene is recommended. The documented massage zone is an example of a vendor-defined mode with two choices, back and head. Each vendor can add other [traits](https://developers.home.google.com/cloud-to-cloud/traits) the device implements. Google does not list a dedicated wake-up alarm trait.

## Each linked side is a BED

This bridge puts all sleep controls on the named bed. The phrases below are examples to test with your speaker. Gemini chooses which command to send. The app may display only some controls.

| Setting | Cloud-to-cloud command | Accepted values | Example request |
|---|---|---|---|
| Power | [OnOff](https://developers.home.google.com/cloud-to-cloud/traits/onoff) | On or off | Turn on Jo’s bed |
| Temperature | [SetTemperature](https://developers.home.google.com/cloud-to-cloud/traits/temperaturecontrol) | 55–110°F, about 12.8–43.3°C. The payload uses Celsius. | Set Jo’s bed to 80 degrees Fahrenheit |
| Warmth | [SetModes](https://developers.home.google.com/cloud-to-cloud/traits/modes) | 21 levels, −10 to +10, including neutral | Set Jo’s bed warmth to minus two |
| Wake time | [SetModes](https://developers.home.google.com/cloud-to-cloud/traits/modes) | 96 times, 4:00 AM to 11:55 AM in five-minute steps | Set the wake time on Jo’s bed to 7 AM |
| Next alarm | [SetToggles](https://developers.home.google.com/cloud-to-cloud/traits/toggles) | Read on or off. Write off to stop today’s wake-up and power down the side. Enabling an alarm is unsupported. | Turn off the alarm on Jo’s bed |

Each time change requires the next enabled ring to fall tomorrow in the Pod time zone. If the existing ring recurs, the bridge creates and verifies a one-time replacement before skipping the next occurrence of the repeating alarm. If a one-time ring is already present, it moves that ring. Check the next ring and date in Eight Sleep. A recurring entry can still display its usual time. A request to turn off the bed itself changes power only.

## Stopping a wake-up

“Turn off Jo’s bed alarm” and “Stop Jo’s bed alarm” depend on Google routing the phrase to the bed’s alarm toggle. If Google handles the phrase as a speaker alarm, try “Turn off the alarm on Jo’s bed.” The bridge receives the resulting command, without the spoken words.

- A stop skips the next pending ring on the Pod’s current local date. It disables a one-time replacement or skips a single occurrence of a repeat. It then turns off that member’s side and verifies both changes.
- If tomorrow’s ring is next, the bridge powers down the side without editing the alarm. It also avoids alarm edits during snooze or within ten seconds of a ring, when the next occurrence could advance during a write.
- The [Eight Sleep connector](https://public-api.8slp.net/connectors#what-it-can-do) has no direct dismiss action. A power-only result confirms power. The API can omit active vibration status. If snoozing or ringing is still reported, the bridge returns an error. Check the physical result separately.
- If the skip succeeded but power-off failed, check the alarm in the app. Use normal bed-off to retry only the power change.

## Alarm verification

After a time change the bridge checks the intended alarm ID, wake methods, local time and next ring twice. Delayed reads get short retries at 200, 450 and 900 ms. A rapid correction waits up to two seconds for an in-flight time change on the same side. For one minute the bridge checks that the previous confirmed ring is visible before planning another change. A stale snapshot cannot turn a correction back to the original time into a false success.

Google receives a per-device [EXECUTE response](https://developers.home.google.com/cloud-to-cloud/intents/execute). Google chooses the spoken wording for each [error code](https://developers.home.google.com/cloud-to-cloud/intents/errors-exceptions).

| Result | Meaning |
|---|---|
| SUCCESS | The requested changes were verified. A power-only stop cannot confirm physical silence. |
| ERROR · alreadyInState | The time was already set or the next wake-up was already skipped. |
| ERROR · deviceBusy | A change is pending, a prior skip or uncertain edit is protected, or the provider throttled requests. |
| ERROR · transientError | The requested change could not be verified. Check the next ring in Eight Sleep before retrying. |

The server retries reads only. It never automatically repeats a timed-out edit or schedules a delayed write after rejecting a queued request. An HTTP 429 during a change pauses edits for the affected member for at least a minute and longer when Retry-After requests it. This is a bridge safeguard. [Eight Sleep’s developer guide](https://public-api.8slp.net/connectors#developers) lists 10 attempted writes in five minutes and 50 per day. Failed attempts count. Creating a new alarm and skipping the old occurrence use separate writes. Reads count toward separate connection and token limits of 60 calls per minute. A failure between creating a replacement and skipping the original can leave both alarms active. Check both entries in the app after an error.

## Example SetModes request

The example uses the member ID `first` from .env.example. The mode and setting keys below come from the device's SYNC response. Send one setting and one side per request.

```json
{
  "requestId": "example-7-am",
  "inputs": [{
    "intent": "action.devices.EXECUTE",
    "payload": {
      "commands": [{
        "devices": [{"id": "first"}],
        "execution": [{
          "command": "action.devices.commands.SetModes",
          "params": {"updateModeSettings": {"wake_time": "wake_0700"}}
        }]
      }]
    }
  }]
}
```

The same command uses `{"updateModeSettings":{"warmth":"level_-2"}}` for cooling level −2. Stopping uses `action.devices.commands.SetToggles` with `{"updateToggleSettings":{"alarm":false}}`. Bed power uses `action.devices.commands.OnOff` with `{"on":false}`. Commands for old alarm IDs, retired scenes, multiple times or multiple people fail without a write.

## Verify after migrating

Deactivate legacy wake and skip routines first. Preserve power routines. Deploy the bridge and [sync devices](https://developers.home.google.com/cloud-to-cloud/intents/sync). The bed IDs remain unchanged. Each linked member should have one bed, with no alarm switch and no preset alarm scenes. The optional email recovery switch has a separate purpose.

Check `journalctl -u eight-home --since "10 minutes ago"` for SYNC and the subsequent EXECUTE. A QUERY only reads status. Match the member and result with the next ring in Eight Sleep. A direct protocol test establishes bridge behavior. A successful spoken test also requires the actual voice request, a matching Google command and an Eight Sleep readback.
