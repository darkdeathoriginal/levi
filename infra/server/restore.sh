#!/usr/bin/env bash
# Replaces the database with a backup: levi restore <file> [--yes]
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

file=${1:-}
if [ -z "$file" ]; then
  echo "Usage: levi restore <file>"
  echo "Backups here:"
  find "$backups" -maxdepth 1 -name '*.dump' 2>/dev/null | sort -r
  exit 1
fi
[ -r "$file" ] || die "Cannot read $file"
compose exec -T postgres pg_restore --list <"$file" >/dev/null || die "$file is not a backup of the database"

if [ "${2:-}" != --yes ]; then
  echo "This replaces all projects, deployments, variables and users with those in $file."
  echo "The data in lasting folders of apps stays as it is; \"levi data import\" goes back for those."
  echo "The current state is saved first. Apps that are running keep running while this happens."
  read -rp 'Type "restore" to continue: ' answer
  [ "$answer" = restore ] || die "Nothing was changed"
fi

say "Saving the current state first"
# Keeps all others, because the one to go back to may be the oldest.
LEVI_OFFSITE=skip LEVI_KEEP_BACKUPS=1000 "$here/backup.sh"

say "Restoring"
compose stop web worker
psql() { compose exec -T postgres "$@"; }
# Into a new database, which then takes the place of the old one. If anything fails, the old one is still there.
psql dropdb --username levi --maintenance-db postgres --if-exists --force levi_new
psql createdb --username levi --maintenance-db postgres levi_new
if ! psql pg_restore --username levi --dbname levi_new --no-owner --exit-on-error <"$file"; then
  compose start worker web
  die "Restoring failed. Nothing was changed"
fi
psql psql --quiet --username levi --dbname postgres --set ON_ERROR_STOP=1 <<'SQL'
select pg_terminate_backend(pid) from pg_stat_activity where datname = 'levi' \g /dev/null
begin;
alter database levi rename to levi_old;
alter database levi_new rename to levi;
commit;
drop database levi_old;
SQL
compose up --detach --no-build --wait worker web

say "Done"
echo "Apps whose image is not on this server are now built again from Git. Watch them in the dashboard."
echo "If variables cannot be decrypted, infra/secrets/master.key is not the key this backup was made with."
