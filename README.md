# Eight Sleep for Google Home

“Hey Google, set the wake time on Jo’s bed to 7 AM.”

Control one or both sides of an Eight Sleep Pod from Google Home. Each sleeper gets a named **Bed** with power, temperature, wake time and an alarm toggle. One Google Home link serves the household. Each member signs in to Eight Sleep separately.

This independent, self-hosted integration runs on a small VPS. Your computer can be off during everyday use. The bridge uses Eight Sleep’s [connector](https://public-api.8slp.net/connectors) with device read and control permissions. It does not request sleep history or change Autopilot.

**[Illustrated Google Home walkthrough](docs/GOOGLE_HOME.md)** · [VPS installation](docs/DEPLOY.md) · [Troubleshooting](docs/FAQ.md) · [Verification checklist](docs/ACCEPTANCE.md)

## What you can say

Use the name assigned to the bed. These are example requests. Google decides how to interpret speech.

| Example | Expected result |
|---|---|
| “Turn on Jo’s side of the bed” | Turn on Jo’s side only. |
| “Set Sam’s bed to 80 degrees Fahrenheit” | Start Sam’s side if off and select the nearest supported level. |
| “Set Jo’s bed warmth to minus two” | Use the Eight Sleep dial directly. |
| “Set the wake time on Jo’s bed to 7 AM” | Move tomorrow’s next wake-up. Keep the repeating schedule. |
| “Turn off the alarm on Sam’s bed” | Skip the upcoming wake-up only if it is today, then turn off Sam’s side. |
| “Turn off Jo’s bed” | Turn off temperature control. Leave alarms alone. |

Use **wake time on [name]’s bed** to distinguish a Pod wake-up from a speaker alarm. Wake times run from 4:00 through 11:55 AM in five-minute steps. A time change requires an existing next ring tomorrow in the Pod time zone. For an alarm already ringing or snoozed, the bridge tries power-off only. Eight Sleep provides no direct dismiss command. Check that vibrations have actually stopped. [Full controls and limits](docs/BED.md)

## Set up your household

You need a Pod with an active membership, a Google Home account, a trusted computer with Node 24, Git, Bash and SSH, and a VPS with a public HTTPS hostname. Each household runs its own bridge and Google developer project.

1. Get the code and run the offline checks.

   ```sh
   git clone https://github.com/ajm339/eight-home.git
   cd eight-home
   npm ci --ignore-scripts
   npm run check
   ```

2. [Create your Google Home project](docs/GOOGLE_HOME.md#1-create-the-project). Save the project ID.
3. [Install on DigitalOcean or another VPS](docs/DEPLOY.md#install). Set each sleeper’s ID, spoken name and side in a private `.env` file using [the template](.env.example). [Configuration reference](docs/CONFIGURATION.md)
4. [Configure Cloud-to-cloud and link your phone](docs/GOOGLE_HOME.md#3-configure-cloud-to-cloud). Get the pairing code from `deploy/pair` in your terminal. Email is optional.
5. Sync devices and [verify each bed](docs/ACCEPTANCE.md). [Optional Google Home scripts](docs/GOOGLE_HOME.md#6-add-power-phrases-on-the-web) add alternate power phrases.

Anyone with access to these devices in Google Home can control either side. A spoken name selects a bed. It does not authenticate the speaker. For an important wake-up, check the next ring in Eight Sleep and keep a backup alarm.

## Give this to a coding agent

[Copy the setup prompt](docs/DEPLOY.md#one-prompt-for-a-coding-agent) for Codex, Claude Code or another agent with access to the checkout. The repo includes [AGENTS.md](AGENTS.md) and [CLAUDE.md](CLAUDE.md).

## Help and development

- [Pairing, reconnecting and troubleshooting](docs/FAQ.md)
- [Upgrade an existing server](docs/DEPLOY.md#recovery-and-updates)
- [Project structure, simulation and contributions](CONTRIBUTING.md)
- [Report a security issue privately](SECURITY.md)

This community project is unaffiliated with Google and Eight Sleep. It uses a private draft integration for each installation.

## License

[MIT](LICENSE) © 2026 ajm339
