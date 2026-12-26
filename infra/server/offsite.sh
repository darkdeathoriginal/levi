#!/usr/bin/env bash
# Encrypted copies of the backups in Google Drive: levi offsite [setup | copy | get [copy]]
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

# Docker for Windows needs Windows paths. Only tests run there.
native() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }

# The name follows from the versions, so an update of Levi that changes them builds a new image.
image=levi-offsite:$(sha256sum <"$here/offsite.Dockerfile" | cut -c1-12)
tool() {
  docker image inspect "$image" >/dev/null 2>&1 || docker build --quiet --tag "$image" - <"$here/offsite.Dockerfile" >/dev/null
  # The settings can be written, because rclone keeps its sign-in fresh there.
  MSYS_NO_PATHCONV=1 docker run --rm --init --env RCLONE_CONFIG=/settings/rclone.conf \
    --volume "$(native "$offsite"):/settings" "$@"
}

# The password is made from master.key. A new server that has the key needs no other secret to read the copies.
key=$infra/secrets/master.key
[ -r "$key" ] || die "Cannot read $key"
RESTIC_PASSWORD=$({ echo levi-offsite && tr -d '\r\n' <"$key"; } | sha256sum | cut -c1-64)
export RESTIC_PASSWORD
access=ro
restic() {
  tool --hostname levi --env RESTIC_PASSWORD --env RESTIC_REPOSITORY=rclone:offsite:levi-backups \
    --volume "$(native "$backups"):/backups:$access" --volume levi_offsite:/root/.cache/restic "$image" --retry-lock 5m "$@"
}

created=
connect() {
  local code=0 problem
  problem=$(restic cat config 2>&1 >/dev/null) || code=$?
  case $code in
    0) ;;
    10)
      restic init >/dev/null || die "Cannot create the folder for the copies"
      created=1
      ;;
    12) die "The copies there were made with another master.key. Put that key in $key to read them" ;;
    *) die "Cannot reach the copies: $problem
If the sign-in has expired, run \"levi offsite setup\" again" ;;
  esac
}

copy() {
  local file data
  file=$(find "$backups" -maxdepth 1 -name 'levi-*.dump' | sort | tail -1)
  [ -n "$file" ] || die "There is no backup yet. Run \"levi backup\""
  data=${file%.dump}.data
  set -- "/backups/$(basename "$file")"
  [ ! -d "$data" ] || set -- "$@" "/backups/$(basename "$data")"
  connect
  # Left behind if the server went down in the middle. Locks that are in use stay.
  restic unlock --quiet
  restic backup --quiet --group-by host "$@"
  restic forget --quiet --group-by host --keep-daily 14 --keep-weekly 8 --keep-monthly 6 --prune
  # Reads some of it back each time, so that damage is noticed before the copies are needed.
  restic check --quiet --read-data-subset 10%
  # Levi warns when this gets old.
  touch "$backups/.offsite"
  echo "Copied $(basename "$file") off the server"
}

usage="Usage: levi offsite [setup | copy | get [copy]]"
command=${1:-list}
case $command in
  setup | list | copy | get) ;;
  *) die "$usage" ;;
esac
if [ "$command" != setup ]; then offsite_ready || die "Not set up yet. Run \"levi offsite setup\""; fi

case $command in
  setup)
    echo "You need a key of your own from Google. SERVER.md explains how to make it, under \"Copies in Google Drive\"."
    read -rp 'Client ID: ' id
    [[ $id =~ ^[0-9A-Za-z_-]+\.apps\.googleusercontent\.com$ ]] || die "A client ID ends with .apps.googleusercontent.com"
    read -rsp 'Client secret (stays invisible): ' secret
    echo
    [[ $secret =~ ^[0-9A-Za-z_-]+$ ]] || die "That is not a client secret"

    umask 077
    final=$offsite
    offsite=$final.new
    rm -rf "$offsite"
    mkdir -p "$offsite" "$backups"
    trap 'rm -rf "$final.new"' EXIT
    # "drive.file": Levi only sees the files that it made itself, not the rest of the Drive.
    printf '[offsite]\ntype = drive\nclient_id = %s\nclient_secret = %s\nscope = drive.file\n' "$id" "$secret" >"$offsite/rclone.conf"
    say "Open the link below on your computer and allow the access"
    echo "It only works while this command runs through a tunnel. If you did not start it like this, press Ctrl+C and do so:"
    echo "  ssh -t -L 53682:127.0.0.1:53682 root@this-server levi offsite setup"
    # On the server's own network, because Google sends the browser back to 127.0.0.1:53682.
    tool --network host --entrypoint rclone "$image" config update offsite config_is_local=true --no-output 2>&1 |
      sed --unbuffered -E '/Redirect URL|authorize rclone/d; s/^.*(http:\/\/127[^ ]+)$/\n  \1\n/; s/^[0-9/]+ [0-9:]+ [A-Z]+ *: //' ||
      die "Signing in did not work"
    grep -q '^token' "$offsite/rclone.conf" || die "Signing in did not work"
    connect
    if [ -n "$created" ]; then
      say "Copying"
      if [ -z "$(find "$backups" -maxdepth 1 -name 'levi-*.dump')" ]; then LEVI_OFFSITE=skip "$here/backup.sh"; fi
      copy
    fi
    rm -rf "$final"
    mv "$offsite" "$final"
    say "Done"
    if [ -z "$created" ]; then
      # On a new server, its own empty backup must not become the newest copy before the real one is back.
      echo "There are copies from before. \"levi offsite\" lists them, \"levi offsite get\" brings the newest one back,"
      echo "and \"levi offsite copy\" adds the newest backup of this server."
    fi
    echo "Every nightly backup is now copied to the folder levi-backups in Google Drive, encrypted."
    echo "Keep $key somewhere else. Nobody can read the copies without it."
    ;;

  list) restic snapshots --compact ;;

  copy) copy ;;

  get)
    connect
    access=rw
    # Not next to the other backups, where the oldest are deleted.
    mkdir -p "$backups/offsite"
    restic restore --quiet "${2:-latest}:/backups" --target /backups/offsite
    echo "These are in $backups/offsite now:"
    find "$backups/offsite" -type f -printf '  %P\n' | sort
    echo "Go back to one with \"levi restore\" for a .dump, and \"levi data import\" for a .tar.gz."
    ;;
esac
