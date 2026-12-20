#!/usr/bin/env bash
# Sets up Levi on a new Ubuntu or Debian server. Run it as root, from a clone of this repository:
#
#   sudo infra/server/install.sh
#
# It asks for what it needs. Answers can also be given as environment variables. Running it again is safe:
# it keeps existing settings, secrets and data.
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

[ "$(id -u)" = 0 ] || die "Run this as root"
# shellcheck disable=SC1091
. /etc/os-release
case ${ID:-} in
  ubuntu | debian) ;;
  *) die "This works on Ubuntu and Debian. Found: ${PRETTY_NAME:-an unknown system}" ;;
esac

env_file=$infra/.env
dns_file=$infra/dns.env
umask 077
touch "$env_file"

setting() { sed -n "s/^$1=//p" "$env_file" | tail -1; }
save() {
  if [ -z "$(setting "$1")" ]; then printf '%s=%s\n' "$1" "$2" >>"$env_file"; fi
}

# ask NAME PATTERN QUESTION [DEFAULT]: from infra/.env, else the environment, else the person.
ask() {
  local name=$1 pattern=$2 question=$3 default=${4:-} value
  value=$(setting "$name")
  value=${value:-${!name:-}}
  while ! [[ $value =~ $pattern ]]; do
    [ -t 0 ] || die "$name is missing or not valid"
    read -rp "$question${default:+ [$default]}: " value
    value=${value:-$default}
  done
  save "$name" "$value"
}

host_name='^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'
say "Settings"
ask LEVI_DASHBOARD_HOST "$host_name" "Address of the dashboard, such as levi.example.com"
ask LEVI_APPS_DOMAIN "$host_name" "Domain for apps, such as apps.example.com (an app is then shop.apps.example.com)"
ask LEVI_ACME_EMAIL '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' "Your email address, to sign in and for certificate notices"
ask LEVI_DNS_PROVIDER '^[a-z0-9]+$' "DNS provider of the domain, by its name in Traefik's list" cloudflare
save LEVI_DASHBOARD_URL "https://$(setting LEVI_DASHBOARD_HOST)"

if [ ! -s "$dns_file" ]; then
  if [ "$(setting LEVI_DNS_PROVIDER)" = cloudflare ]; then
    token=${CF_DNS_API_TOKEN:-}
    if [ -z "$token" ]; then
      [ -t 0 ] || die "CF_DNS_API_TOKEN is missing"
      echo "Create a Cloudflare API token with the permission Zone / DNS / Edit for this domain."
      read -rsp "Token (it is not shown): " token
      echo
    fi
    [ -n "$token" ] || die "The token is empty"
    printf 'CF_DNS_API_TOKEN=%s\n' "$token" >"$dns_file"
  else
    die "Write the keys of your DNS provider to $dns_file as NAME=value, then run this again.
The names are listed at https://doc.traefik.io/traefik/https/acme/#providers"
  fi
fi

# Also if someone wrote them by hand: only root may read these.
chmod 600 "$env_file" "$dns_file"

say "Installing Docker and system updates"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy ca-certificates curl git openssl ufw unattended-upgrades
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" \
    >/etc/apt/sources.list.d/docker.list
  chmod a+r /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -qy docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
if [ ! -e /etc/docker/daemon.json ]; then
  # Containers keep running while Docker itself is updated.
  mkdir -p /etc/docker
  printf '{ "live-restore": true }\n' >/etc/docker/daemon.json
  chmod a+r /etc/docker/daemon.json
  systemctl restart docker
fi
systemctl enable --now docker
docker compose version >/dev/null || die "Docker is installed without Compose. Install docker-compose-plugin"

memory_mb=$(($(sed -n 's/^MemTotal: *\([0-9]*\).*/\1/p' /proc/meminfo) / 1024))
free_mb=$(df --output=avail -m / | tail -1)
[ "$memory_mb" -ge 1800 ] || die "This server has $memory_mb MB of memory. Levi needs at least 2 GB, better 8 GB"
[ "$free_mb" -ge 15000 ] || die "Only $free_mb MB of disk are free. Levi needs at least 15 GB, better 80 GB"
# Half of the memory for builds, between 1.5 and 4 GB. The rest is for running apps.
half=$((memory_mb / 2))
save LEVI_BUILD_MEMORY_MB "$((half < 1536 ? 1536 : half > 4096 ? 4096 : half))"
if [ "$memory_mb" -lt 7500 ] && [ -z "$(swapon --noheadings --show)" ] && [ "$free_mb" -ge 25000 ] && [ ! -e /swapfile ]; then
  say "Adding 4 GB of swap, because memory is short"
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

say "Firewall"
# Every port SSH uses now stays open, or this would lock you out.
ssh_ports=$({ sshd -T 2>/dev/null | sed -n 's/^port //p'; echo "${SSH_CONNECTION:-}" | awk '{ print $4 }'; } | grep -E '^[0-9]+$' | sort -u || true)
for port in ${ssh_ports:-22} 80 443; do ufw allow "$port/tcp" >/dev/null; done
ufw --force enable >/dev/null
echo "Open: SSH (${ssh_ports:-22}), 80 and 443"

say "Secrets"
save POSTGRES_PASSWORD "$(openssl rand -hex 24)"
key=$infra/secrets/master.key
if [ ! -s "$key" ]; then openssl rand -base64 32 >"$key"; fi
# The dashboard runs as user 1000 in its container, and reads the key from there.
chown 1000:1000 "$key"
chmod 400 "$key"
mkdir -p "$backups"

"$here/start.sh"
ln -sfn "$here/levi" /usr/local/bin/levi

say "Nightly backup"
cat >/etc/systemd/system/levi-backup.service <<UNIT
[Unit]
Description=Back up Levi's database
After=docker.service

[Service]
Type=oneshot
ExecStart=$here/backup.sh
UNIT
cat >/etc/systemd/system/levi-backup.timer <<'UNIT'
[Unit]
Description=Back up Levi's database every night

[Timer]
OnCalendar=*-*-* 03:15
RandomizedDelaySec=15min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
chmod 644 /etc/systemd/system/levi-backup.*
systemctl daemon-reload
systemctl enable --now levi-backup.timer
"$here/backup.sh"

say "Waiting for the certificate"
dashboard=$(setting LEVI_DASHBOARD_HOST)
ready=
for _ in $(seq 60); do
  # Asks this server directly, so it also works before the DNS records are there.
  if curl -fsS --max-time 5 --resolve "$dashboard:443:127.0.0.1" "https://$dashboard/login" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 5
done
if [ -z "$ready" ]; then
  compose logs --tail 200 traefik | grep -iE 'acme|certificate' | tail -5 || true
  die "There is no valid certificate yet. Check the DNS provider's keys in $dns_file, then run this again"
fi
echo "HTTPS works"

for name in "$dashboard" "levi-check.$(setting LEVI_APPS_DOMAIN)"; do
  getent hosts "$name" >/dev/null || echo "Still to do: $name has no DNS record. Point it to this server."
done

say "Levi is ready"
levi login "$(setting LEVI_ACME_EMAIL)"
cat <<DONE

Keep a copy of this file somewhere else. Without it, a backup cannot be used:
  $key

The backups in $backups are on this server only. To copy them elsewhere, see the README.
DONE
