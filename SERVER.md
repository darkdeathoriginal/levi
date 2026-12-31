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

2. Put this repository on the server.

   ```sh
   sudo git clone https://github.com/darkdeathoriginal/levi.git /opt/levi
   ```

   `levi update` later installs whatever is newest there. To decide yourself what gets installed, or to change something,
   fork the repository and clone your fork instead.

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

## On a server you already use, behind a tunnel

If the server also runs other programs and is reached through a tunnel, such as Cloudflare Tunnel, use:

```sh
sudo /opt/levi/infra/server/install.sh --tunnel
```

Levi then opens no port to the internet, and leaves the firewall, Docker's settings and other containers alone. Docker with
Compose and buildx has to be there already. Builds get a low priority, so that other programs go first.

Cloudflare's free certificates cover `shop.example.com`, but not `shop.apps.example.com`. So give `example.com` as the
domain for apps. Names that you use for something else keep working, as long as their rules come first:

```yaml
ingress:
  - hostname: something-else.example.com
    service: http://localhost:3000
  - hostname: levi.example.com
    service: http://localhost:8880
  - hostname: "*.example.com"
    service: http://localhost:8880
  - service: http_status:404
```

`levi.example.com` and `*.example.com` also need DNS records that point to the tunnel.

## Domains of single projects

Under **Domains** in a project's settings, add any name you own, such as `shop.com`. The page shows what to set up for it,
and Levi checks by itself when the name leads here. The live version answers there from the first moment on, so you can add
the name before you move it, and nobody sees a gap. The address that Levi gives keeps working, and previews stay there.

- **With a server of its own:** create an A record with the server's IP address. Levi gets a certificate for this one name
  once it leads here. Port 80 has to stay open for that.
- **Behind a tunnel:** the name needs a DNS record that points to the tunnel, and a rule in the tunnel's settings. To
  need no more rules, let the last one send every other name to Levi: `- service: http://localhost:8880`. Levi answers
  names that it does not know with 404.
- `shop.com` and `www.shop.com` are two names. Add both if both should work.
- A second name under your domain for apps works too, such as `other.example.com`. It needs no DNS record.
- Some apps have their own address in a variable, for sign-in or links. Change it there too, and deploy again.
- The dashboard and GitHub show the first name that works.

## Node servers

An app without Next.js, Vite or Create React App, but with a `start` script, runs as a Node server: Express, WebSockets and
so on. Levi runs the script itself, after `prestart` if there is one, so no `npm` process stays in between.

- The server must listen on `0.0.0.0`, on the port in the `PORT` variable. Levi sets it to 3000.
- **Next.js or Vite with a server of its own:** set the start command in the project's settings, such as `node server.js`.
  Without it, Levi serves the app the usual way and leaves that server out.
- If `/` answers with 500 or above, set another health path.
- The image contains the whole project with all its dependencies, so it is larger than that of a Next.js app.

## Apps that keep files

Each deployment starts from the code in Git, so files that an app saves are gone after the next one. To keep them, name
their folders under **Lasting folders** in the project's settings, such as `data, uploads`, and deploy. Folders count from
the app's own folder.

- **Only the live version uses them.** The running version stops before the next one starts, so each deployment or
  rollback interrupts the app for some seconds. If the new version does not start, the old one comes back.
- A version that does not go live by itself, as after a rollback, is built but does not run until you make it live.
- Previews get an empty folder of their own, never the real data.
- A rollback goes back to the old code, not to the old data.
- **SQLite:** put the database in a folder of its own, and point the app there, for example with
  `DATABASE_URL=file:./data/app.db`. A folder that also holds code, such as `prisma`, would hide later versions of it.

A project with lasting folders has a **Database** page in the dashboard. It shows the tables of every SQLite file in them,
with search and sorting. Everyone who may sign in to Levi can see this data, but nobody can change it there.

To bring in files that an app already has on this server, deploy it to Levi once, stop the old program, and copy them:

```sh
levi data import my-app data /root/my-app/data
```

This replaces the folder, after a backup. `levi data` lists the folders and their sizes. Deleting a project leaves its data
on the server; `levi data delete <volume>` removes it for good.

## What cannot move to Levi yet

- Apps that reach something on the server through `localhost`. Inside Levi, `localhost` is the app itself.

## The `levi` command

| Command | Does |
|---|---|
| `levi login you@example.com` | Allows someone and prints a sign-in link |
| `levi status` | Shows the services, the disk, the newest backup and [what strangers could reach](#security-of-the-server) |
| `levi server-logs worker` | Follows the log of Levi itself |
| `levi data` | Shows the lasting folders of apps, copies files in, and deletes old ones |
| `levi alerts setup` | Sends alerts to you with Telegram |
| `levi backup` | Backs up now |
| `levi offsite` | Copies backups to Google Drive, and brings them back |
| `levi restore <file>` | Goes back to a backup |
| `levi update` | Backs up, then installs the newest version, if it [passed its tests](#updates) |

`levi` alone lists the rest. Run it as root.

## Updates

`levi update` first asks GitHub whether the new version passed its tests. If they are still running, it waits up to 5
minutes. If they failed, or GitHub does not answer, it stops and nothing changes. To install that version anyway:

```sh
levi update --untested
```

GitHub does not run the tests of a fork until you turn them on under **Actions** there. Levi also cannot see them if the
repository is private. It then says so, and installs the version.

## Security of the server

`levi status` also looks at the server itself, and names what strangers could use to get in. It only looks, and changes
nothing.

**SSH accepts passwords.** Programs all over the internet guess them day and night. Use a key instead: put yours in
`~/.ssh/authorized_keys`, and sign in with it once from a new terminal. Only then turn passwords off, and keep the old
terminal open until a new one works:

```sh
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\n' > /etc/ssh/sshd_config.d/00-keys-only.conf
sshd -t && systemctl reload ssh
```

**Programs that the whole internet can reach.** Behind a tunnel, visitors need no open port, but anyone who finds the address
of the server gets to these programs directly, past Cloudflare. For each of them:

- Let it listen on `127.0.0.1` only. For a container, that is `127.0.0.1:3000:3000` instead of `3000:3000`.
- Or close its port with a firewall such as `ufw`. That does not work for the ports of containers, because Docker leads them
  past it. Containers that use a program of the server need a rule that lets them in.
- Or, if it is meant to be open, note it in `/opt/levi/infra/.env`: `LEVI_OPEN_PORTS=25,3000`. It is then left out.

Levi knows the firewall of the server, but not one at your provider, which may close more. It looks at TCP only, and if it
does not understand a rule, it counts the port as open.

**Updates wait for a restart.** Some only work once the server has restarted. Levi and its apps come back by themselves.

## Memory

Levi's own services take a few hundred MB, however many apps there are. During a build, up to `LEVI_BUILD_MEMORY_MB`
comes on top.

If a deployment says that the build ran out of memory, its log shows what it was doing. Often one large package is the
reason. To allow more, raise `LEVI_BUILD_MEMORY_MB` in `infra/.env`, run `docker rm -f buildx_buildkit_levi0`, and then
`infra/server/start.sh`. Leave enough for the apps that are running.

If you compare with pm2: for an app that is started with `npm start`, pm2 shows only the small `npm` process, not the
server that it starts, and not what was moved to swap.

## Backups

Every night the database goes to `infra/backups`, and the newest 14 are kept. They contain projects, settings,
deployments, build logs, page views and encrypted variables, but not the apps: those are built again from Git. What apps printed and
their metrics are not in a backup either.

Lasting folders of apps are saved at the same time, each as a `.tar.gz` in a folder next to the database's file. SQLite
databases are copied safely while they are in use. A folder that did not change shares its file with the backup before, so
it takes no extra space. To go back to one:

```sh
levi data import my-app data infra/backups/levi-20270101-030000.data/my-app.1a2b3c4d/data.tar.gz
```

These files are on the same disk as everything else, so also keep copies somewhere else.

### Copies in Google Drive

`levi offsite setup` connects a Google account. From then on, every nightly backup is also copied to the folder
`levi-backups` in its Drive. The copies are encrypted before they leave the server, and Levi can only see the files that
it made there itself. It keeps one for each of the last 14 days, 8 weeks and 6 months. Files that did not change take no
extra space.

First make a key of your own at Google. It is free:

1. Open [console.cloud.google.com](https://console.cloud.google.com) and create a project, such as `levi-backups`.
2. Search for **Google Drive API** and enable it.
3. Open **Google Auth Platform** and press **Get started**. Any name will do. Choose **External** as the audience.
4. Under **Audience**, press **Publish app**. Otherwise Google ends the access after 7 days. If the button is grey, Google
   first wants the address of a home page and a privacy policy under **Branding**.
5. Under **Clients**, create a client of the type **Desktop app**. Google then shows a client ID and a client secret.

Then run this on your own computer. Google sends your browser back through the tunnel that `-L` opens:

```sh
ssh -t -L 53682:127.0.0.1:53682 root@your-server levi offsite setup
```

It asks for both values, shows a link to open, and makes the first copy.

| Command | Does |
|---|---|
| `levi offsite` | Lists the copies |
| `levi offsite copy` | Copies the newest backup now |
| `levi offsite get` | Brings the newest copy back to `infra/backups/offsite`. Add an ID from the list for another one |

The copies can only be read with `infra/secrets/master.key`, so keep that file somewhere else too, and not only in the
same Drive. Do not delete the project at Google: Levi can only see its files with a client of that project.

### Copies in another place

Create an executable `infra/after-backup.sh`. It gets the path of each new backup, and then the folder with the data of
apps if there is any. With [rclone](https://rclone.org), for example:

```sh
#!/bin/sh
rclone copy "$1" my-storage:levi
[ -z "$2" ] || rclone copy "$2" "my-storage:levi/$(basename "$2")"
```

**When the server is lost:** on a new one, clone the repository, put your saved key in `infra/secrets/master.key`, run the
installer, then `levi restore <file>`. If the backups are in Google Drive, first run `levi offsite setup` with the same
client ID, and `levi offsite get`. The installer keeps a key that is already there. Levi sees that the images are missing
and builds the apps again. They start with empty lasting folders: bring those back with `levi data import`. Previews from
forks need a new approval.

## Alerts

Levi warns when

- a **new version** of an app fails to build or to start, and again when deploying works. Previews are left out: their pull
  request shows it.
- the live version of an app is **down** for 2 minutes: it does not answer, or answers with 500 or above at its health path.
- an app **keeps crashing**: it was restarted 3 times within 10 minutes.
- a **[job](README.md#jobs)** fails, and again when it works.
- the **disk** is 85% full. Levi clears build caches first. At 95% it does not start new builds, so that running apps are
  safe.
- there is no **backup** from the last 36 hours, or none was copied to Google Drive in that time.

The dashboard shows all but the first on every page. When something is solved, Levi says so too.

To get these as messages in Telegram, run this on the server. It explains how to make a bot, which takes a minute:

```sh
levi alerts setup
```

`levi alerts test` sends a test message. To stop, remove the two `LEVI_TELEGRAM_` lines from `infra/.env` and run
`infra/server/start.sh`.

For Slack or Discord, add the address of a webhook to `infra/.env` instead, and run `infra/server/start.sh`:

```
LEVI_ALERT_URL=https://hooks.slack.com/services/...
```

### When the whole server is down

Then it cannot send anything, and it does not see problems between a visitor and the server either, such as a tunnel that
is down. `infra/monitor` covers both: a small program that runs at Cloudflare, not on the server. Every minute it opens
Levi's sign-in page. After 3 failures in a row it writes to the same Telegram chat, and again when Levi is back. It fits
into Cloudflare's free plan.

Set up Telegram on the server first, as above. Then run these on your own computer, in this repository. The first opens
your browser to sign in to Cloudflare:

```sh
pnpm dlx wrangler@4 login
```

```sh
pnpm dlx wrangler@4 deploy --config infra/monitor/wrangler.jsonc
```

The last one hands Levi's address and the bot from the server to Cloudflare, without showing them:

```sh
ssh root@your-server "grep -E '^LEVI_(DASHBOARD_URL|TELEGRAM_TOKEN|TELEGRAM_CHAT)=' /opt/levi/infra/.env" | pnpm dlx wrangler@4 secret bulk --config infra/monitor/wrangler.jsonc
```

A message then says that Levi is now watched from outside. Cloudflare can take up to 15 minutes to start a new monitor. If
nothing has come by then, see why under **Workers & Pages**, `levi-monitor`, **Logs**. Run the last command again after you
change the bot or the address. `pnpm dlx wrangler@4 delete --config infra/monitor/wrangler.jsonc` removes it all.

If Cloudflare itself has a problem, the monitor may be silent too. Any other uptime monitor that checks
`https://levi.example.com/login` works as well.

## Certificates

Traefik gets and renews them by itself. While you are still trying things out, add this to `infra/.env` first, or
Let's Encrypt may block you for a week after too many attempts. Browsers do not trust these test certificates, and the
installer stops at that check:

```
LEVI_ACME_SERVER=https://acme-staging-v02.api.letsencrypt.org/directory
```

Afterwards remove the line, and the old certificates with `docker volume rm levi_certs` while Traefik is stopped.
