# Set up Google Home

[Overview](../README.md) · [VPS commands](DEPLOY.md) · [Troubleshooting](FAQ.md)

There are three Google surfaces. The **Developer Console** tells Google how to contact your bridge. The **phone app** links the household and assigns rooms. **Google Home for web** adds optional power phrases. You can use the beds before creating any scripts.

| Step | Where | What to verify |
|---|---|---|
| [1. Project](#1-create-the-project) | Developer Console | Project ID and Google account |
| [2. Server](#2-prepare-the-bridge-and-accounts) | VPS and trusted computer | Correct profile count and HTTPS |
| [3. Integration](#3-configure-cloud-to-cloud) | Developer Console | Bed, OAuth fields and saved draft |
| [4. Linking](#4-link-the-phone) | Google Home app | Named beds in the correct room |
| [5. Sync](#5-verify-the-device-list) | Speaker and Home Graph Viewer | One bed per enrolled sleeper |
| [6. Power phrases](#6-add-power-phrases-on-the-web) | Google Home for web | Optional scripts saved and active |
| [7. Live check](#7-test-a-real-command) | Speaker, server and Eight Sleep app | Intended change on the correct side |

Screenshots show the private pilot’s saved settings, cropped to exclude account and server details. The pairing image shows the pilot with an empty code field. The version in this repository omits the pilot’s logo. The examples use Jo on the right and Sam on the left. Replace them with your household.

## 1. Create the project

1. Check the profile picture and selected home in the Google Home app. Use that same Google account in the [Google Home Developer Console](https://console.home.google.com/). A separate browser profile helps if several accounts are signed in.
2. If you already have the project, choose **Open**. For a new install choose **Create a project → Create project**, enter a descriptive name, then **Create new project**. The account owner should review any agreements.
3. Find the **project ID** in the project selector or settings. Copy the exact ID, including any suffix. The project name, numeric project number and OAuth client ID are different values. [Google’s project guide](https://developers.home.google.com/cloud-to-cloud/project/create)
4. Set these variables in your local shell using your actual project ID and DNS hostname. Use a bare hostname with no path or scheme.

```sh
export GOOGLE_PROJECT_ID='your-project-id'
export BRIDGE_HOST='bed.example.org'
```

## 2. Prepare the bridge and accounts

1. Follow [Choose one hosting route](DEPLOY.md#choose-one-hosting-route) and **Install steps 1–4**. Reuse the project above. The installer creates a server-side Eight Sleep client. Running `src/cli/setup.ts` with the project ID creates the separate Google linking secret.
2. In Eight Sleep, open the Pod selector. Record each person’s displayed side. Copy [the household example](../.env.example) into the private location specified in the installer. Keep the IDs stable. The first entry can be either side.
3. The install commands enroll the first member. Run `deploy/reconnect second` from the checkout for the second member if present. Enroll members one at a time. Open the printed loopback URL on the computer running the command. Verify the displayed name and side, sign in to that person’s account and approve only device read and control. Use a different browser profile for the second person.
4. Wait for **Verified member and installed credentials. Service active.** for each member. A browser success page alone is insufficient. The second account can also be added after linking by syncing again.
5. Check that the public health endpoint returns `{"ok":true}` and an unauthenticated fulfillment POST returns HTTP 401. Confirm the service reports the expected number of live profiles.

```sh
curl -fsS "https://$BRIDGE_HOST/health"
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "https://$BRIDGE_HOST/fulfillment"
ssh eight-home 'journalctl -u eight-home -n 12 --no-pager'
```

## 3. Configure Cloud-to-cloud

### Select the device

1. On the project home page choose **Add cloud-to-cloud integration**. On first setup, follow **Resources → Next: Develop → Next: Setup**. For an existing integration choose **Cloud-to-cloud → Develop → Edit**. Reuse it for the second sleeper.
2. On **Setup & configuration**, enter **Eight Sleep for Google Home**. Select **Bed**. Google learns each bed’s features when it requests the device list.
3. Upload a transparent 144 × 144 PNG named exactly `YOUR_PROJECT_ID.png` using an icon you have permission to use. The pilot image shows the branding we tested. Give your file your own project ID.

![Developer Console with Cloud-to-cloud expanded, Develop selected and the saved draft’s Edit button](screenshots/console-develop.jpg)

![Setup and configuration with the integration name, Bed type and transparent icon requirements](screenshots/console-bed.jpg)

### Fill in Account Linking

Google connects to your VPS. The VPS handles Eight Sleep authorization separately. In the table, replace `bed.example.org` with your real HTTPS hostname.

| Console field | Value |
|---|---|
| OAuth Client ID | `eight-home` |
| Client secret | The value of `secret` from the VPS file `/var/lib/eight-home/.config/eight-home/google.json` |
| Authorization URL | `https://bed.example.org/authorize` |
| Token URL | `https://bed.example.org/token` |
| Cloud fulfillment URL | `https://bed.example.org/fulfillment` |
| Local fulfillment | Off |
| App Flip for Android and iOS | Both off |
| Scope(s) | Leave empty |
| Send client credentials through HTTP Basic auth | Leave unchecked as in the pilot |
| Log level | Error logs |

Transfer the client secret privately into the console. Keep it out of chat, screenshots and terminal transcripts. Use the authorization code flow. The bridge checks the Google redirect against the project ID from step 1. The Eight Sleep callback on the trusted computer is separate. Leave the Eight Sleep scopes and the MCP URL out of this form.

![Account Linking with the fixed client ID eight-home and the client secret label](screenshots/console-linking.jpg)

![App Flip off, Scope blank and HTTP Basic auth unchecked](screenshots/console-options.jpg)

### Save and verify

Click **Save** at the bottom. Return to **Develop** and verify the integration appears as **Draft**. Reopen **Edit** if you need to check the hostnames. Leave the private integration in draft. **Next: Test** opens developer testing tools. The phone link is the next step for this household. [Google’s configuration guide](https://developers.home.google.com/cloud-to-cloud/integration/create)

![Error logs selected and the blue Save button at bottom right](screenshots/console-save.jpg)

## 4. Link the phone

1. In Google Home, select your home and tap **+ → Link app or service → Works with Google**. Some versions show **Device → Add a different way → Works with Google Home**.
2. Search for **Eight Sleep for Google Home**. A private draft may appear with a **[test]** prefix. Select your integration and check the sign-in page is on your own bridge hostname.
3. When the **One-time pairing code** field appears, run `deploy/pair` from the local checkout in your own private terminal. This generates a single-use code over SSH. With clipboard sharing enabled, `deploy/pair --copy` copies it instead. This replaces the clipboard. Clear it after pasting.
4. Enter the latest code within 15 minutes. Tap **Link Google Home** and finish the handoff in the app. No email is sent by default. [Optional email pairing](DEPLOY.md#optional-pairing-by-email)
5. Select each **Bed** in turn, tap **Next** and assign the correct home and room. Use the same room for both if they share a Pod. Record the exact room and device names shown in Google Home.

![The bridge’s one-time pairing page with the empty code field and Link Google Home button](screenshots/pairing.jpg)

## 5. Verify the device list

Say **“Hey Google, sync my devices.”** Repeat after adding a sleeper or changing device names or traits. Expect one Bed per enrolled member. The optional reconnect email feature adds a separate recovery switch per member. There should be no standalone alarm switches or alarm scenes.

For an independent check, open [Home Graph Viewer](https://home-testsuite.webapps.google.com/devices) under the linked account. Enter the project ID and click **Refresh** or **Sync**. Match the IDs to your private household file and check for type **BED**. A refresh here shows Google’s stored list. Check the bridge log for a new `action.devices.SYNC` to verify Google fetched the list.

If the old switches remain, [follow the sync checklist](FAQ.md#old-alarm-switches-are-offline). Keep the existing account link.

## 6. Add power phrases on the web

This step is optional. The pilot kept one power script per person and deactivated the old alarm scripts. Wake time, [alarm stop](BED.md#stopping-a-wake-up) and temperature use the Bed controls directly. A fixed alarm scene cannot carry an arbitrary new time.

1. Open [Google Home for web](https://home.google.com/) with the linked account. Select the correct home. Open **Automations** and look under **Household routines**. If the editor is missing, check [Google’s Public Preview instructions](https://support.google.com/googlehome/answer/13323253?hl=en).
2. If that member already has a power routine, open its title to edit. Otherwise click **Add new** at bottom right. Avoid the play icon. It can run multiple actions.

| Navigation | Create a script |
|---|---|
| ![Automations in the left navigation](screenshots/web-automations.jpg) | ![Add new button](screenshots/web-add.jpg) |

3. Generate the YAML on your trusted computer where the private household file is installed. Use the correct ID and exact room name. Copy only the output of **one** command per script.

```sh
node src/cli/voice-script.ts first power "Main Bedroom"
# After saving the first routine, generate the second if needed.
node src/cli/voice-script.ts second power "Main Bedroom"
```

4. In a new script replace the entire sample template with the generated YAML. For an existing script preserve intentional custom phrases and unrelated actions. In each `devices` line use the editor’s autocomplete to select the actual bed and room. The generated name is a starting point. For instance your editor may say `Jo's Bed - Bedroom` instead of `Jo's side - Main Bedroom`. Check both the on and off actions target the same member.

![Blank Script Editor showing the starter template to replace](screenshots/web-editor.jpg)

<details>
<summary>Example output for Jo with the default on and off phrases</summary>

```yaml
metadata:
  name: "Jo's Eight Sleep bed power"
  description: "Eight Sleep controls for Jo only."
automations:
  - starters:
      - type: assistant.event.OkGoogle
        eventData: query
        is: "Turn on Jo's bed"
    actions:
      - type: device.command.OnOff
        devices: "Jo's side - Main Bedroom"
        on: true
  - starters:
      - type: assistant.event.OkGoogle
        eventData: query
        is: "Turn off Jo's bed"
    actions:
      - type: device.command.OnOff
        devices: "Jo's side - Main Bedroom"
        on: false
```

</details>

5. Click **Validate**. Resolve errors in the bottom panel. Click **Save**. On a new script **Activate** may be disabled until it has been saved. Turn it on if needed, save any pending changes, then reopen the routine and verify the switch remains blue.

![Before saving, the bottom bar has Save, Validate and a disabled Activate switch](screenshots/web-controls.jpg)

![The saved power routine has a blue Activate switch and an execution log icon](screenshots/web-active.jpg)

6. Repeat for the other member. For upgrades, deactivate only legacy Eight Sleep wake-time and skip routines. Leave unrelated household automations alone. If a phrase is already working, avoid adding another routine for it.
7. To use the longer phrasing from the pilot, put the following in the private `~/.config/eight-home/power-phrases.json` before generating the first script. This yields “Turn on Jo’s side of the bed”, “Turn on Jo’s side of bed” and “Turn off Jo’s side of the bed”. Regenerate, validate and save after changes. [Other templates](DEPLOY.md#google-home-voice-controls)

```json
{"first":{"on":["sideThe","side"],"off":["sideThe"]}}
```

## 7. Test a real command

1. Pick an agreed time and note both sides’ current state in Eight Sleep. For alarm tests record the next ring, date, skip status and repeating schedule. Avoid testing a skip on an important wake-up.
2. On the trusted computer run `ssh eight-home 'journalctl -u eight-home -f'`. Say one phrase from the [command table](../README.md#what-you-can-say). For a script, the clock icon in the editor also opens execution logs.
3. Check for **Home control** with the right member, command and result. **SYNC** lists devices. **QUERY** reads state. **EXECUTE** carries a change. The bridge receives structured commands rather than a transcript.
4. Verify the result in Eight Sleep and check the other side. For a correction, use the bed’s full name again and look for a second command. A one-time change appears under the next ring. The regular weekday time can remain visible.
5. Restore any agreed test changes, verify the result and stop log following with Ctrl+C. Do not skip the next ring just to undo a time edit. [Acceptance checklist](ACCEPTANCE.md) · [Troubleshooting](FAQ.md)
