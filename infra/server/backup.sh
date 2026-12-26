#!/usr/bin/env bash
# Saves the database and the lasting folders of apps to infra/backups, and keeps the newest ones.
# Runs every night, or with "levi backup".
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

umask 077
mkdir -p "$backups"
file=$backups/levi-$(date -u +%Y%m%d-%H%M%S).dump
data=${file%.dump}.data
trap 'rm -rf "$file.part" "$data.part"' EXIT

compose exec -T postgres pg_dump --username levi --format custom --exclude-table-data=visitor_keys levi >"$file.part"
# Read it back: a dump that was cut off must not count as a backup.
compose exec -T postgres pg_restore --list <"$file.part" >/dev/null || die "The new backup cannot be read"
mv "$file.part" "$file"
echo "Saved $file ($(du -h "$file" | cut -f1))"

previous=$(find "$backups" -maxdepth 1 -name 'levi-*.data' | sort | tail -1)
failed=
while IFS='|' read -r -u 3 volume project folder; do
  # Part of the project's id, because a deleted project may have had the same name.
  name=$project.${volume:10:8}/${folder//\//+}.tar.gz
  mkdir -p "$(dirname "$data.part/$name")"
  if ! with_data "$volume" --entrypoint node "$tools" --no-warnings --input-type=module - <"$here/snapshot.mjs" | gzip --no-name --fast >"$data.part/$name"; then
    rm -f "$data.part/$name"
    failed="$failed $project/$folder"
    continue
  fi
  # Nothing changed: both backups share one file, so it takes no extra space.
  if [ -n "$previous" ] && cmp --silent "$previous/$name" "$data.part/$name"; then ln -f "$previous/$name" "$data.part/$name"; fi
  echo "Saved $folder of $project ($(du -h "$data.part/$name" | cut -f1))"
done 3< <(data_volumes)
extra=()
if [ -d "$data.part" ]; then
  mv "$data.part" "$data"
  extra=("$data")
fi

# Your own script, for example to copy the file to another place. It gets the path of the new backup, and of the
# folder with the data of apps if there is any.
if [ -x "$infra/after-backup.sh" ]; then
  "$infra/after-backup.sh" "$file" "${extra[@]}" || die "The backup is saved, but after-backup.sh failed"
fi

find "$backups" -maxdepth 1 -name 'levi-*.dump' -printf '%f\n' | sort -r | tail -n "+$((${LEVI_KEEP_BACKUPS:-14} + 1))" |
  while read -r old; do rm -rf "${backups:?}/$old" "${backups:?}/${old%.dump}.data"; done

# Not before an update or a restore: those should not depend on another company's service.
if offsite_ready && [ "${LEVI_OFFSITE:-}" != skip ]; then
  "$here/offsite.sh" copy || die "The backup is saved on this server, but could not be copied off it"
fi

[ -z "$failed" ] || die "The database is saved, but not the data of:$failed"
