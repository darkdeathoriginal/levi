#!/usr/bin/env bash
# The lasting folders of apps: levi data [import <project> <folder> <source> | delete <volume>]
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

confirm() {
  local answer
  read -rp "Type \"$1\" to continue: " answer
  [ "$answer" = "$1" ] || die "Nothing was changed"
}

command=${1:-list}
case $command in
  list)
    found=
    while IFS='|' read -r -u 3 volume project folder; do
      [ -n "$found" ] || printf '%-20s %-24s %8s  %-8s %s\n' PROJECT FOLDER SIZE USED VOLUME
      found=1
      size=$(with_data "$volume" --entrypoint du "$tools" -sh /data </dev/null | cut -f1)
      used=no
      # With --all, because a paused app needs its data too.
      [ -z "$(docker ps --all --quiet --filter "volume=$volume")" ] || used=yes
      printf '%-20s %-24s %8s  %-8s %s\n' "$project" "$folder" "$size" "$used" "$volume"
    done 3< <(data_volumes)
    [ -n "$found" ] || echo "No app has a lasting folder yet. Set them in a project's settings, then deploy it."
    ;;

  import)
    [ $# -ge 4 ] || die "Usage: levi data import <project> <folder> <a folder, or a .tar.gz of a backup> [--yes]"
    project=$2 folder=${3%/} source=$4
    volume=$(data_volumes | awk -F'|' -v p="$project" -v f="$folder" '$2 == p && $3 == f { print $1 }')
    [ -n "$volume" ] || die "$project has no lasting folder \"$folder\". Add it in the project's settings and deploy once first"
    [ "$(wc -l <<<"$volume")" = 1 ] || die "There is also data of a deleted project with this name. See \"levi data\", and delete the old volume first"
    if [ -d "$source" ]; then
      pack() { tar --create --gzip -C "$source" .; }
    else
      [ -r "$source" ] || die "Cannot read $source"
      tar --list --gzip --file - <"$source" >/dev/null 2>&1 || die "$source is not a .tar.gz file"
      pack() { cat "$source"; }
    fi
    if [ "${5:-}" != --yes ]; then
      echo "This replaces everything in \"$folder\" of $project with $source. The app is down while it happens."
      echo "The current data is backed up first. If another program still uses the source, stop that program now."
      confirm import
    fi

    say "Backing up"
    # Keeps all others, because the one to go back to may be the oldest.
    LEVI_OFFSITE=skip LEVI_KEEP_BACKUPS=1000 "$here/backup.sh"

    say "Copying"
    # Otherwise the worker would start the app again in the middle.
    compose stop worker
    apps=$(docker ps --quiet --filter "volume=$volume")
    again() {
      # shellcheck disable=SC2086
      [ -z "$apps" ] || docker start $apps >/dev/null
      compose up --detach --no-build --wait worker
    }
    trap again EXIT
    # shellcheck disable=SC2086
    [ -z "$apps" ] || docker stop --time 10 $apps >/dev/null
    # The old files only go once all new ones are there.
    pack | with_data "$volume" --user 0 --entrypoint sh "$tools" -c '
      set -e
      cd /data
      rm -rf .levi-new
      mkdir .levi-new
      trap "rm -rf /data/.levi-new" EXIT
      tar --extract --gzip --no-same-owner -C .levi-new
      find . -mindepth 1 -maxdepth 1 ! -name .levi-new -exec rm -rf {} +
      find .levi-new -mindepth 1 -maxdepth 1 -exec mv {} . \;
      chown -R node:node .
      chmod -R u+rwX .'
    trap - EXIT
    again
    echo "Done. $project uses the new data"
    ;;

  delete)
    volume=${2:-}
    line=$(data_volumes | grep -F "$volume|" || true)
    [ -n "$volume" ] && [ -n "$line" ] || die "Usage: levi data delete <volume>, with a name that \"levi data\" shows"
    [ -z "$(docker ps --all --quiet --filter "volume=$volume")" ] || die "An app still uses it"
    IFS='|' read -r _ project folder <<<"$line"
    if [ "${3:-}" != --yes ]; then
      echo "This deletes \"$folder\" of $project for good. Only the backups that were already made keep a copy."
      confirm delete
    fi
    docker volume rm "$volume" >/dev/null
    echo "Deleted"
    ;;

  *) die "Usage: levi data [import <project> <folder> <source> | delete <volume>]" ;;
esac
