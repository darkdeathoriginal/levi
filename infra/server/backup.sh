#!/usr/bin/env bash
# Saves the database to infra/backups and keeps the newest ones. Runs every night, or with "levi backup".
set -euo pipefail
# shellcheck source=common.sh
. "$(dirname "$(readlink -f "$0")")/common.sh"

umask 077
mkdir -p "$backups"
file=$backups/levi-$(date -u +%Y%m%d-%H%M%S).dump
trap 'rm -f "$file.part"' EXIT

compose exec -T postgres pg_dump --username levi --format custom levi >"$file.part"
# Read it back: a dump that was cut off must not count as a backup.
compose exec -T postgres pg_restore --list <"$file.part" >/dev/null || die "The new backup cannot be read"
mv "$file.part" "$file"
echo "Saved $file ($(du -h "$file" | cut -f1))"

# Your own script, for example to copy the file to another place. It gets the path of the new backup.
if [ -x "$infra/after-backup.sh" ]; then
  "$infra/after-backup.sh" "$file" || die "The backup is saved, but after-backup.sh failed"
fi

find "$backups" -maxdepth 1 -name 'levi-*.dump' -printf '%f\n' | sort -r | tail -n "+$((${LEVI_KEEP_BACKUPS:-14} + 1))" |
  while read -r old; do rm -f "${backups:?}/$old"; done
