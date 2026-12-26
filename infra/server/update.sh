#!/usr/bin/env bash
# Updates Levi itself to the newest version of its branch. Deployed apps keep running.
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

cd "$infra/.."
[ -z "$(git status --porcelain)" ] || die "There are changes in $(pwd). Commit or undo them first"
say "Backing up"
LEVI_OFFSITE=skip "$here/backup.sh"
say "Getting the new version"
git pull --ff-only
# From a new process, because this script may just have been replaced.
exec "$here/start.sh"
