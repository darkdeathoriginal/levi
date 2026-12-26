# Shared by the server scripts. Sourced, not run.
# shellcheck shell=bash

infra=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)
backups=$infra/backups
# How to reach the copies outside this server. Tests use another folder.
offsite=${LEVI_OFFSITE_DIR:-$infra/secrets/offsite}
offsite_ready() { [ -s "$offsite/rclone.conf" ]; }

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

# The lasting folders of apps, one per line: volume|project|folder
data_volumes() {
  docker volume ls --filter label=levi.data=1 --format '{{.Name}}|{{.Label "levi.project"}}|{{.Label "levi.folder"}}' | sort
}

tools=levi-cli
# Runs something next to the files of one volume, in /data. The labels keep Compose from taking it for its own.
with_data() {
  local volume=$1
  shift
  MSYS_NO_PATHCONV=1 docker run --rm --interactive --network none --user node \
    --label com.docker.compose.project= --label com.docker.compose.service= \
    --mount "type=volume,source=$volume,target=/data" "$@"
}

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() {
  printf '\nError: %s\n' "$*" >&2
  exit 1
}
