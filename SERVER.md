# Running Levi on a server

## What you need

- A server with **Ubuntu or Debian** that does nothing else. 4 processors, 8 GB of memory and 80 GB of disk are a good
  start. 2 GB of memory and 15 GB of free disk are the least.
- A **domain**, and a DNS provider that Traefik supports, such as Cloudflare.
- An **API key** of that DNS provider that may edit the domain's records. Levi uses it to prove that the domain is yours,
  which a wildcard certificate requires. For Cloudflare, create a token with the permission *Zone / DNS / Edit*.

## Install

1. Create two DNS records that point to the server's IP address. At Cloudflare, set them to "DNS only" for the start.

   | Type | Name | For |
   |---|---|---|
   | A | `levi.example.com` | The dashboard |
   | A | `*.apps.example.com` | Every app |

2. Put this repository on the server. Push it to a private repository of yours first, so that `levi update` works later.

   ```sh
   git clone https://github.com/you/levi.git /opt/levi
   ```

3. Run the installer. It asks for the two addresses, your email address and the key.

   ```sh
   sudo /opt/levi/infra/server/install.sh
   ```

It installs Docker, opens only SSH, 80 and 443 in the firewall, turns on automatic security updates, creates the secrets,
starts Levi, plans a nightly backup, waits for the certificate, and prints a link to sign in. If something goes wrong,
fix it and run it again: it keeps settings, secrets and data.

**Then copy `/opt/levi/infra/secrets/master.key` to a safe place.** A backup is useless without it.

For another DNS provider, give its name from
[Traefik's list](https://doc.traefik.io/traefik/https/acme/#providers), and first write its keys to `infra/dns.env` as
`NAME=value`.

## The `levi` command

| Command | Does |
|---|---|
| `levi login you@example.com` | Allows someone and prints a sign-in link |
| `levi status` | Shows the services, the disk and the newest backup |
| `levi server-logs worker` | Follows the log of Levi itself |
| `levi backup` | Backs up now |
| `levi restore <file>` | Goes back to a backup |
| `levi update` | Backs up, then installs the newest version |

`levi` alone lists the rest. Run it as root.

## Backups

Every night the database goes to `infra/backups`, and the newest 14 are kept. They contain projects, settings,
deployments, build logs and encrypted variables, but not the apps: those are built again from Git. What apps printed and
their metrics are not in a backup either.

These files are on the same disk as everything else. To keep copies elsewhere, create an executable
`infra/after-backup.sh`. It gets the path of each new backup. With [rclone](https://rclone.org), for example:

```sh
#!/bin/sh
exec rclone copy "$1" my-storage:levi
```

**When the server is lost:** on a new one, clone the repository, put your saved key in `infra/secrets/master.key`, run the
installer, then `levi restore <file>`. The installer keeps a key that is already there. Levi sees that the images are
missing and builds the apps again. Previews from forks need a new approval.

## Alerts

The dashboard shows a warning on every page when the disk is 85% full, or when there is no backup from the last 36 hours.
At 85% Levi clears build caches first; at 95% it does not start new builds, so that running apps are safe.

To get these as messages too, add the address of a Slack or Discord webhook to `infra/.env` and run
`infra/server/start.sh`:

```
LEVI_ALERT_URL=https://hooks.slack.com/services/...
```

If the whole server is down, it cannot send anything. A free uptime monitor that checks
`https://levi.example.com/login` covers that.

## Certificates

Traefik gets and renews them by itself. While you are still trying things out, add this to `infra/.env` first, or
Let's Encrypt may block you for a week after too many attempts. Browsers do not trust these test certificates, and the
installer stops at that check:

```
LEVI_ACME_SERVER=https://acme-staging-v02.api.letsencrypt.org/directory
```

Afterwards remove the line, and the old certificates with `docker volume rm levi_certs` while Traefik is stopped.
