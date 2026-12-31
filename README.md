# Eight Sleep for Google Home

“Hey Google, set the wake time on Jo’s bed to 7 AM.”

Control one or both sides of an Eight Sleep Pod from Google Home. Each sleeper gets a named **Bed** with power, temperature, wake time and an alarm toggle. One Google Home link serves the household. Each member signs in to Eight Sleep separately.

This independent, self-hosted integration runs on a small VPS. Your computer can be off during everyday use. The bridge uses Eight Sleep’s [connector](https://public-api.8slp.net/connectors) with device read and control permissions. It does not request sleep history or change Autopilot.

**[Illustrated Google Home walkthrough](docs/GOOGLE_HOME.md)** · [VPS installation](DEPLOY.md) · [Troubleshooting](docs/FAQ.md) · [Verification checklist](ACCEPTANCE.md)

## What you can say

Use the name assigned to the bed. These are example requests. Google decides how to interpret speech.

| Example | Expected result |
|---|---|
| “Turn on Jo’s side of the bed” | Turn on Jo’s side only. |
| “Set Sam’s bed to 80 degrees Fahrenheit” | Start Sam’s side if off and select the nearest supported level. |
| “Set Jo’s bed warmth to minus two” | Use the Eight Sleep dial directly. |
| “Set the wake time on Jo’s bed to 7 AM” | Move tomorrow’s next wake-up. Keep the repeating schedule. |
| “Turn off the alarm on Sam’s bed” | Skip the next wake-up. Leave temperature control alone. |
| “Turn off Jo’s bed” | Turn off temperature control. Leave alarms alone. |

Use **wake time on [name]’s bed** to distinguish a Pod wake-up from a speaker alarm. Wake times run from 4:00 through 11:55 AM in five-minute steps. A time change requires an existing next ring tomorrow in the Pod time zone. The bridge cannot silence an alarm already ringing. [Full controls and limits](BED.md)

## Install it yourself

You need a compatible Pod with active membership, a Google account that can manage the intended Home, a trusted computer with Node 24, Git, Bash and SSH, and a public HTTPS hostname for your VPS. Anyone with access to these devices in the household may be able to change either side. A spoken name selects a bed and does not authenticate the speaker.

1. **Get the code.** If you already have this checkout, start at the install command. Substitute your fork’s URL if needed.

   ```sh
   git clone https://github.com/ajm339/eight-home.git
   cd eight-home
   npm ci --ignore-scripts
   npm test
   ```

2. **Create a Google developer project.** [Record the project ID](docs/GOOGLE_HOME.md#1-create-the-project) before configuring the server.
3. **Install the bridge and enroll each member.** Follow [DigitalOcean or another VPS](DEPLOY.md#choose-one-hosting-route). The pilot used 1 vCPU, 1 GiB RAM, 25 GiB disk and a reserved IPv4 address. Start from [household.example.json](household.example.json). Keep the real file outside Git.
4. **Configure the console and link the phone.** [Resume the walkthrough at step 3](docs/GOOGLE_HOME.md#3-configure-cloud-to-cloud). No email provider is needed. The pairing code comes from `deploy/pair` in a private terminal.
5. **Sync and check the beds.** Expect one Bed per connected sleeper. [Add optional power phrases on the web](docs/GOOGLE_HOME.md#6-add-power-phrases-on-the-web) only if needed. Alarm and temperature controls work through the beds.
6. **Verify a real request.** Compare what Google sent with what the Eight Sleep app shows. [Use the checklist](ACCEPTANCE.md) to avoid changing someone’s alarm unexpectedly.

This is a community project, unaffiliated with Google or Eight Sleep. Each installation uses a private draft Google integration. Every household needs its own project, server and credentials. This repo does not provide a public Google Home service.

## Give this to a coding agent

Paste this into Codex, Claude Code or another agent with access to the checkout.

> Set up Eight Sleep for Google Home for my household. Read AGENTS.md, DEPLOY.md and docs/GOOGLE_HOME.md first. Check what’s already installed. Use my project, hostname and verified bed sides. Confirm costs before provisioning. Run the terminal steps, guide me through consent, sign-in and phone linking, and keep all secrets and codes out of chat. Start without email. Verify the device list and each person’s connection. Only test real changes we agree on. Report which commands reached the bridge, what Eight Sleep confirmed and what still needs a spoken test.

[Codex instructions](AGENTS.md) · [Claude Code instructions](CLAUDE.md)

## Day-to-day help

- **No email arrived?** The default pairing flow sends none. [Get a code](docs/GOOGLE_HOME.md#4-link-the-phone).
- **One side disconnected?** Run `deploy/reconnect first` or substitute the affected member ID. Leave Google linked. [Optional recovery email](DEPLOY.md#email-recovery-for-a-disconnected-member)
- **Google said it worked but the alarm looks wrong?** Check the next ring and [trace the command](docs/FAQ.md#google-said-it-worked-but-the-alarm-didnt-move).
- **Old alarm switches still visible?** Say “Hey Google, sync my devices.” [More fixes](docs/FAQ.md)

## Privacy and support

Keep your household file, access tokens, server address, logs and personal screenshots private. Use fictional names in examples. Report suspected security issues through [private vulnerability reporting](SECURITY.md). For an important wake-up, verify the next ring in Eight Sleep and keep a backup alarm until you have tested your setup.

## Development

Use Node 24. Run `npm ci --ignore-scripts` and `npm test`. Tests use synthetic households. A passing test does not prove speech recognition or a physical Pod change. Use a separate `EIGHT_HOME_DIR` for local experiments. Simulation mode models power and level only. Never refresh a local copy of a production grant. [Release and recovery steps](DEPLOY.md#recovery-and-updates)
