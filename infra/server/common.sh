# Shared by the server scripts. Sourced, not run.
# shellcheck shell=bash

infra=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)
backups=$infra/backups

# The files that make up this installation. Tests set LEVI_OVERLAY to use the local stack instead.
compose() {
  docker compose --file "$infra/compose.yml" --file "$infra/${LEVI_OVERLAY:-compose.prod.yml}" "$@"
}

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() {
  printf '\nError: %s\n' "$*" >&2
  exit 1
}
