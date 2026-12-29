#!/usr/bin/env bash
# Tells what strangers could use to get into this server. Part of "levi status". It only looks, and changes nothing.
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

if [ "$(id -u)" != 0 ]; then
  echo "Security: not checked, because only root can see everything. Use: sudo levi status"
  exit
fi

collect() {
  # sshd is often in a folder that only the search path of root has.
  PATH=$PATH:/usr/sbin:/sbin
  echo "=== known"
  sed -n 's/^LEVI_OPEN_PORTS=//p' "$infra/.env" | tail -1
  echo "=== ssh"
  if command -v sshd >/dev/null; then sshd -T || echo unreadable; fi
  echo "=== programs"
  ss -Hltnp
  echo "=== containers"
  docker ps --format '{{.Names}}|{{.Label "com.docker.compose.project"}}|{{.Ports}}'
  echo "=== outside"
  { ip -4 route show default; ip -6 route show default; } | sed -n 's/.* dev \([^ ]*\).*/\1/p'
  echo "=== ipv6"
  ip -6 -oneline address show scope global
  echo "=== firewall4"
  if command -v iptables-save >/dev/null; then iptables-save; fi
  echo "=== firewall6"
  if command -v ip6tables-save >/dev/null; then ip6tables-save; fi
  echo "=== restart"
  if [ -e /var/run/reboot-required ]; then echo needed; fi
}

# In a container, because a server needs no Node of its own.
collect 2>/dev/null | docker run --rm --interactive --network none --entrypoint node "$tools" --input-type=module --eval "$(cat "$here/security.mjs")"
