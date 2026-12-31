# Security and privacy

This is a self-hosted bridge for a single household. Google Home users with access to these devices can issue commands to either connected bed. Names select devices. They do not verify speaker identity.

## Reporting a problem

For a suspected vulnerability, use [Report a vulnerability](https://github.com/ajm339/eight-home/security/advisories/new) on GitHub. Include a minimal reproduction with fictional accounts, the affected version and expected behavior. Do not use a public issue for a security report.

For ordinary troubleshooting, share only the command type, error code, software versions and a description of the symptom. Omit real names, wake times, device identifiers, project IDs, server addresses and screenshots containing private data.

## Operating a private instance

- Use a separate project, host and credential store for each household. Keep personal files outside the checkout. The default local path is `~/.config/eight-home/`. The VPS runs as `eight-home` and uses `/var/lib/eight-home/.config/eight-home/`.
- Keep the data directory private to its owner and secret files at mode 0600. Protect backups. Never share OAuth callback URLs, access or refresh tokens, pairing codes, SSH keys or email provider credentials.
- Expose only the [documented HTTPS routes](deploy/Caddyfile). Restrict SSH to trusted administrators. Keep the bridge listener, enrollment and recovery helpers on loopback.
- Use the active VPS as the only owner of production refresh tokens. Keep test data separate. Check device scopes and each member’s side at enrollment.
- Review `git diff --cached` before pushing. Ignore rules cannot protect files already tracked. Inspect screenshots for account, address and household details.
- If credentials are exposed, revoke or rotate them with the issuing service promptly. Reconnect affected members or relink the affected service as appropriate. Removing a file from Git alone cannot invalidate a credential.
