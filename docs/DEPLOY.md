# Eight Sleep for Google Home on a VPS

The bridge runs on a dedicated Ubuntu 24.04 x86-64 server. It uses one Google Home service. Each member signs in separately to give the service control over their own side. The everyday commands do not require a laptop. Keep a local computer with Node 24, Git and SSH available for enrollment and recovery. See [acceptance checks](ACCEPTANCE.md) for what remains unverified.

## One prompt for a coding agent

> Read AGENTS.md, docs/GOOGLE_HOME.md, docs/DEPLOY.md and docs/ACCEPTANCE.md in this checkout. Install this integration in my own Google Home project and a fresh VPS. Check the current limitations first. Ask me for my household names and actual Pod sides, Google Home account, domain and hosting budget. Confirm the target provider, project and region before purchasing anything. Keep household names, IDs and side mappings in a private .env file outside Git. Use the correct project ID for the icon. Never copy the original household's private configuration or credentials. Use a private data directory per household. Handle the terminal work and walk me through each browser or phone step that requires me. When I reach the Google Home code screen, offer to run deploy/pair --copy on my trusted desktop with my permission to replace the clipboard. Never print codes in chat or use a remote clipboard. If unavailable, let me run deploy/pair in a private terminal. Skip email configuration. Verify SSH, HTTPS, OAuth refresh, Pod identity and restart recovery. Run each customized acceptance check on Google Home at an agreed time. Report observed results separately from simulations. Do not claim unsupported voice commands work.

For a shorter prompt, see [README](../README.md#give-this-to-a-coding-agent). Start with [the Google project](GOOGLE_HOME.md#1-create-the-project) if you do not have one.

## Choose one hosting route

**DigitalOcean.** Create a project and add your SSH public key. Choose a nearby region. The Basic 1 GiB, 1 vCPU, 25 GiB plan has room for the app and Caddy. Confirm the live price and account context. If you use the CLI, set the variables below to your own values. Run the create commands only once.

```sh
doctl --context "$CONTEXT" projects list
doctl --context "$CONTEXT" compute ssh-key list
doctl --context "$CONTEXT" compute droplet create eight-home \
  --project-id "$PROJECT_UUID" --region "$REGION" --size s-1vcpu-1gb \
  --image ubuntu-24-04-x64 --ssh-keys "$SSH_KEY_ID" --wait
doctl --context "$CONTEXT" compute reserved-ip create --droplet-id "$DROPLET_ID"
doctl --context "$CONTEXT" projects resources list "$PROJECT_UUID"
```

Use the reserved address for DNS. Keep it attached to avoid idle-address charges. If replacing a server, transfer the address only after the replacement is ready. [Reserved IP pricing](https://docs.digitalocean.com/products/networking/reserved-ips/details/pricing/)

**Other VPS.** Select a clean Ubuntu 24.04 x86-64 instance with 1 GiB RAM, SSH key access and a dedicated public IPv4. Reserve a persistent address if the provider lets you. Install on a separate host to avoid changing another service's HTTPS configuration.

## Install

1. Point a hostname you control at the public address with a DNS A record. Remove stale AAAA records for that hostname if the host lacks IPv6. Permit inbound TCP 80 and 443 and restrict SSH to administrators. Keep port 49383 private. Verify the SSH host key with the provider console. Set up an SSH alias named `eight-home` for the root account and the chosen key. These commands assume a fresh dedicated host.
2. Open the project from [walkthrough step 1](GOOGLE_HOME.md#1-create-the-project) or create it under the same Google account used on your phone. Record its project ID. Set `GOOGLE_PROJECT_ID` locally to that ID and `BRIDGE_HOST` to your hostname without a scheme.
3. From the local checkout run the following commands. The archive contains committed files only. Keep personal settings outside the archive. Replace the example member IDs in the commands if you chose different ones. The installer uses the Node 24 release checksums, Caddy and a dedicated service account.

```sh
npm ci --ignore-scripts
npm run check
ssh eight-home 'install -d /opt/eight-home'
git archive HEAD | ssh eight-home 'cd /opt/eight-home && tar -xf - && bash deploy/install'
# Create a private household file using .env.example as the template.
# Replace the sample names and verify both sides in the Eight Sleep app.
umask 077
mkdir -p "$HOME/.config/eight-home"
cp -n .env.example "$HOME/.config/eight-home/.env"
chmod 600 "$HOME/.config/eight-home/.env"
${EDITOR:-vi} "$HOME/.config/eight-home/.env"
ssh eight-home 'umask 077; cd /var/lib/eight-home/.config/eight-home && test ! -e .env && cat >.env && chown eight-home:eight-home .env' < "$HOME/.config/eight-home/.env"
ssh eight-home "cd /opt/eight-home && sudo -Hu eight-home /opt/node24/bin/node src/cli/setup.ts $GOOGLE_PROJECT_ID"
deploy/reconnect first
ssh eight-home 'systemctl enable --now eight-home'
```

Keep each member ID stable after setup. The examples use first and second. Choose IDs of 2 to 24 lowercase letters. Use distinct names and sides. Remove all three second-member variables for a single sleeper. [Configuration and precedence](CONFIGURATION.md)

Open the printed loopback link on the same computer, click sign in when ready, and finish promptly. Grant device read and control. Leave sleep data unchecked. The connector tests the member's reported side before it installs a replacement credential. Check service status before continuing.

4. Configure HTTPS. These commands replace the default Caddy site on a new server. Use only your own validated hostname.

```sh
sed 's/{$BRIDGE_HOST}/'"$BRIDGE_HOST"'/g' deploy/Caddyfile | ssh eight-home \
 'cat >/etc/caddy/Caddyfile && caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy'
curl -fsS "https://$BRIDGE_HOST/health"
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "https://$BRIDGE_HOST/fulfillment"
```

Expect a healthy JSON response and HTTP 401 for the unauthenticated request. Caddy may need a minute for certificate issuance. Check `journalctl -u caddy` privately if issuance fails.

5. Follow [the console screenshots and field table](GOOGLE_HOME.md#3-configure-cloud-to-cloud). In Cloud-to-cloud → Develop, add the integration, choose Bed, and upload a transparent 144 × 144 PNG named after your project ID. Use your own branding. Set the client ID to `eight-home`. Transfer the secret from the server's private `/var/lib/eight-home/.config/eight-home/google.json` directly into Google’s client secret field. Do not put it in chat, shell history or Git. Set the authorization, token and fulfillment URLs to your HTTPS origin followed by `/authorize`, `/token` and `/fulfillment` respectively. Save and verify the changes.
6. [Link on the phone](GOOGLE_HOME.md#4-link-the-phone). In the Google Home phone app choose Home → + → Link app or service, then search for the test integration. On versions that show Device instead, choose Add a different way or Works with Google Home. Once the code field appears, use one of these options on your own computer with SSH access. No email account or API key is needed.

   - Run `deploy/pair --copy` on macOS or Linux with pbcopy, wl-copy or xclip. It replaces the clipboard. Paste on the phone if you have clipboard sharing enabled. Clear the clipboard afterward.
   - Otherwise run `deploy/pair` yourself in a private terminal and type the displayed code on your phone. Keep it out of agent transcripts.

   Tap **Link Google Home** within 15 minutes. Each new SSH code replaces the previous SSH code. If it expires, repeat the command. Check that the correct bed appears. If you have a second member who is not already enrolled, run `deploy/reconnect second` using their own browser session. Ask Google to sync devices. Confirm both names and sides before testing changes.

## Recovery and updates

When upgrading an earlier JavaScript installation, keep the same IDs, private data directory and OAuth client. The new service can read the existing private `household.json` if no member variables exist. To migrate, copy the IDs, names and sides into the private `.env` on both machines. Keep the original configuration for rollback. Confirm that the new systemd unit starts `src/server.ts`. No TypeScript compiler is needed on the VPS.

- If one member loses access, run `deploy/reconnect first` or `deploy/reconnect second` from the local checkout. The second argument can override the SSH alias. If present, the local file `~/.config/eight-home/ssh.conf` supplies the SSH configuration. Credentials move over SSH and the service restarts. No redeployment is required. Finish the sign-in in the browser where it started. A failed sign-in leaves the installed credential in place. Check the terminal for “Verified member and installed credentials” and an active service. Use the original Eight Sleep account for each member. A different account on the same side or a duplicate of another member is rejected.
- If Google loses its link, open the existing service in the phone app and use `deploy/pair` for a new code. Do not unlink to fix a single member's expired grant.
- For a restart check, use `ssh eight-home 'systemctl restart eight-home && systemctl is-active eight-home'`, verify HTTPS again, then check the actual bed status from Google Home. HTTP health alone proves only reachability.
- Keep encrypted backups of the private service directory. Never run two instances that refresh the same grant. Restore with service ownership and file mode 0600. If a refresh token was rotated after backup, reauthorize that member.
- For updates record the current commit, run tests, upload the new archive to a staging directory, install locked dependencies and run tests there. Stop the service, swap the application directory, install the unit, reload systemd and restart. Roll back to the previous directory if checks fail. Keep credentials separate from releases.

[Eight Sleep connector permissions](https://public-api.8slp.net/connectors) · [Google setup](https://developers.home.google.com/cloud-to-cloud/integration/create)

## Temperatures

Choose a dial level (−10 through +10), Fahrenheit or Celsius. Google sends degree requests in Celsius. The bridge estimates the nearest supported whole dial level using [Eight Sleep's published temperature bands](https://help.eightsleep.com/en_us/can-i-see-what-the-temperature-is-in-degrees-in-my-app-B1cCYLCpT). These conversions are approximate. For example, 80°F translates to 0 and 108°F to +9. While the bed is on, the bridge estimates its setpoint from the reported dial level using the same curve. It does not report a measured surface temperature. Google can use this estimate with a 1.5 °C relative step for warmer or cooler adjustments. Physical temperature and the app's displayed value may vary. Ask Google to sync devices after updating the integration. Address one member and one device at a time. The bridge rejects grouped changes to avoid changing the wrong person's settings. Use `npm run convert -- 108 F`, `npm run convert -- 26.5 C` or `npm run convert -- -3 level` to preview the default translation.

To refine the curve while the side is on and the app displays Fahrenheit, compare the current setpoint with the API's current level by running the following command with the actual displayed value in place of DISPLAY_F. The command reads the level and saves a private calibration point on your server.

```sh
ssh eight-home 'cd /opt/eight-home && sudo -Hu eight-home /opt/node24/bin/node src/cli/calibrate.ts second DISPLAY_F'
```

Restart the service after recording points. Ask Google to sync devices after a change in supported traits.

## Alarm behavior

Each bed has a wake time mode and an alarm toggle. See [bed settings and example SetModes requests](BED.md). Moving a wake time affects only tomorrow’s next ring. Turning the alarm off skips an eligible upcoming ring today and powers down that side. If the next ring is tomorrow, only power changes. Dismissing a ringing or snoozed alarm through power-off is unverified. The bridge rounds a fractional thermal level to the nearest writable whole level for the one-time replacement only. The recurring alarm keeps its original settings. Check the next ring before retrying a failed request. A verified time change can be corrected immediately. The bridge remembers Google request IDs across restarts. It pauses a member’s changes for one minute after a skip or an uncertain result and respects longer rate limits from Eight Sleep. See [alarm verification](BED.md#alarm-verification).

## Optional pairing by email

The Google Home link persists until disconnection or revocation. This email code is only for linking a household. It does not replace each person's Eight Sleep authorization.

1. [Verify a sending domain or subdomain in Resend](https://resend.com/docs/dashboard/domains/introduction). Create a sending-only key restricted to that domain. Do not send credentials to the project maintainer.
2. On your VPS store a private file named `/var/lib/eight-home/.config/eight-home/email.json`, owned by `eight-home` with mode 0600. Use the three fields below. Use a private editor or secret manager. Never put the populated file in the checkout, logs or command history.

```json
{"from":"pairing@notify.example.org","to":"owner@example.org","apiKey":"REPLACE_IN_PRIVATE_FILE_ONLY"}
```

3. Restart the eight-home service. When linking a new household from Google Home, tap **Email me a code**. Enter the eight digits in that same screen within ten minutes. Five incorrect attempts expire the code. The server accepts at most four requests per hour, at least one minute apart, and keeps only the latest email code in memory. Restarting the service invalidates outstanding email codes.
4. The recipient is fixed in server configuration. Never let visitors choose an address to authorize access to a shared bed. If delivery fails, run `deploy/pair` over your trusted SSH connection instead. To disable email, remove the private email configuration, restart and revoke the sending key.

This configuration is for one household only. Do not use one deployment to onboard unrelated households.

## If the browser succeeds but the server transfer fails

A browser approval is only the first step. The installer checks that the VPS verified the member and side, restarted the service and passed its health check. If the connection breaks, it retries once with the same approval. Reopen the recovery link on the same computer or rerun `deploy/reconnect MEMBER_ID` with the same SSH host to resume before the access token expires. A confirmed wrong account or side requires a fresh sign-in.

Pending grants are sensitive. They are kept outside Git in a private directory under `~/.config/eight-home/pending/` scoped to the host, OAuth client, household and member. Successful installation or explicit rejection removes the staged token. On the next attempt an expired pending token is discarded. If you abandon a transfer, remove its pending directory after the installer has exited. Never post these files in chat. The installer loads its transfer steps before launching the browser, so replacing the launcher during a checkout update cannot skip them.

## When Eight Sleep needs another sign-in

Access tokens on the pilot lasted one hour. The bridge renews them on demand within the last minute or on the next request after expiry. Two observed refresh tokens each had a 59-day lifetime from issuance. A renewal moved the expiration forward. These are observations, not a guaranteed maximum session duration. If unused long enough, revoked, or rejected, a member may need to sign in again.

### Email recovery for a disconnected member

Eight Sleep rejected the pilot's HTTPS OAuth callback with invalid_redirect_uri. The [supported local sign-in](https://public-api.8slp.net/connectors) requires a trusted computer. The email is a shortcut to that computer's local sign-in page. Opening it on a phone or a different computer cannot complete the flow. No passwords or authorization tokens are sent in the email.

1. During installation configure email as above and set `"recoveryAlerts":true` in the same private file. Restart the bridge and ask Google to sync devices. This adds one named reconnect email switch per enrolled member.
2. On a trusted computer with the local .env matching the VPS, SSH and Bash configured, start `npm run recovery` from the checkout. Keep this loopback helper running when opening a recovery email. It listens on 127.0.0.1 port 49381. Do not expose it to the network. Daily bed controls still run entirely on the VPS.
3. If a renewal fails with invalid_grant or a missing refresh token, Google receives authFailure. Google chooses the wording. A failed bed command cannot initiate a custom email conversation. To request instructions, turn on the affected member’s **Eight Sleep Reconnect Email** switch. Confirm Google's prompt. The bridge only attempts delivery after a failed renewal for that member and explicit acknowledgement. A restart clears the failure flag, so try querying the device again first. Successful sends have a ten-minute cooldown.
4. Open the email on the trusted computer. If the mail client blocks loopback links, copy the displayed local address into a browser. Confirm the name and side. Choose **Reconnect Eight Sleep**, then sign in to the original account. Wait for the browser to confirm verification. Keep the existing Google Home link.
5. If Google Home itself was unlinked, use the pairing process above. A disconnected Google service cannot deliver commands to the bridge.

Agent setup prompt: “Configure the repo's opt-in email recovery using my private email configuration on the VPS. Start npm run recovery on my trusted computer. Keep the loopback pages private, verify the member mapping and wait for me to sign in. Never show credentials in chat.”

## Google Home voice controls

Use the [bed commands](BED.md) directly. When upgrading, deactivate both old wake and skip scripts for each member. Remove references to standalone alarm switches and preset scenes. Keep existing bed power scripts. Ask Google to sync devices after deployment.

To generate optional power synonyms, use the actual member ID and room name.

```sh
node src/cli/voice-script.ts first power "Main Bedroom"
```

The generator defaults to one on phrase and one off phrase per bed. To keep custom wording when regenerating, place an optional `power-phrases.json` beside the private `.env` on the machine running the generator. Configure only the desired templates for each member and direction. The available keys are `bed`, `side`, `sideThe`, `eightSleep` and `eightSleepEnd`. The last form puts the power word at the end. A minimal example is `{"first":{"on":["bed"],"off":["eightSleepEnd"]}}`. Keep household speech history out of the repository.

Follow the [web editor screenshots](GOOGLE_HOME.md#6-add-power-phrases-on-the-web). In [Google Home for web](https://home.google.com/), choose Automations and Add new for a new script, or edit the matching existing routine. Match the bed using autocomplete, validate the script and save it. Repeat for the second bed. A single manual run can trigger more than one power action. Test individual voice phrases on the speaker.

Use the member’s name in requests. Google sends the bed ID without a verified speaker identity. Temperature on an off side starts that side at the requested dial level in one operation. On an active side, the bridge changes temperature only.
