# Shared by the server scripts. Sourced, not run.
# shellcheck shell=bash

infra=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)
backups=$infra/backups

# The kind of server: compose.prod.yml has it to itself, compose.tunnel.yml shares it. install.sh notes it in
# infra/.env. Tests set LEVI_OVERLAY to use the local stack instead.
overlay() {
  local noted
  noted=$(sed -n 's/^LEVI_OVERLAY=//p' "$infra/.env" 2>/dev/null | tail -1)
  echo "${LEVI_OVERLAY:-${noted:-compose.prod.yml}}"
}

compose() {
  docker compose --file "$infra/compose.yml" --file "$infra/$(overlay)" "$@"
}

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() {
  printf '\nError: %s\n' "$*" >&2
  exit 1
}
