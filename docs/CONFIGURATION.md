# Household configuration

Copy [the template](../.env.example) to `~/.config/eight-home/.env` on the setup computer. The VPS uses `/var/lib/eight-home/.config/eight-home/.env`. Follow [the install steps](DEPLOY.md#install) to set ownership and permissions. Use the same member IDs on both machines.

| Variable | Purpose |
| --- | --- |
| `EIGHT_MEMBER_1_ID` | Stable device and credential key. Use 2–24 lowercase letters. Avoid reserved names such as `client`, `grant`, `google`, `left` and `right`. |
| `EIGHT_MEMBER_1_NAME` | Name spoken to Google. Use a distinct name with up to 31 characters. |
| `EIGHT_MEMBER_1_SIDE` | Exactly `left` or `right` from the Eight Sleep app. |
| `EIGHT_MEMBER_2_ID`, `EIGHT_MEMBER_2_NAME`, `EIGHT_MEMBER_2_SIDE` | Optional second member. Supply all three or remove all three. Each member needs a different ID, name, side and Eight Sleep account. |
| `EIGHT_ROOM` | Optional Google room hint and default for the voice script generator. Defaults to Bedroom. |

A member's ID stays the same if you rename the device. Changing an ID creates a new device identity and selects a different credential file. After editing, restart the service, sync devices and compare both sides with the app. Update any custom power scripts separately.

## Which settings take effect?

1. If the process has any `EIGHT_MEMBER_` variables, they supply the **entire** member list. An incomplete set fails validation.
2. Otherwise the bridge reads member variables from the private directory’s `.env`. It ignores files in the working directory.
3. Only when neither source contains member variables can an older installation use its private `household.json`. This lets existing households upgrade without re-enrollment.
4. The room can be overridden independently. Process variables take priority over the file.

Set `EIGHT_HOME_DIR` in the shell to select an alternate private directory before running Node. Set `EIGHT_MODE` in the process environment to `simulation` or `live` for the server. The systemd unit selects live mode. These two variables do not load from the household file.

Keep OAuth grants, pairing state, calibration, email credentials and generated project secrets in the private data directory. Use directory mode 0700 and file mode 0600. Never commit a real household or post the contents of this directory. [Recovery and updates](DEPLOY.md#recovery-and-updates)
