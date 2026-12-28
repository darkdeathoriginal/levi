#!/usr/bin/env bash
# Updates Levi itself to the newest version of its branch, if that passed its tests at GitHub. Deployed apps keep running.
# levi update [--untested]
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

[ $# -eq 0 ] || [ "$*" = --untested ] || die "Usage: levi update [--untested]"

cd "$infra/.."
[ -z "$(git status --porcelain)" ] || die "There are changes in $(pwd). Commit or undo them first"
say "Looking for a new version"
git fetch
new=$(git rev-parse '@{upstream}')
if git merge-base --is-ancestor "$new" HEAD; then
  echo "There is none. Building this one again"
elif [ "${1:-}" = --untested ]; then
  echo "Found ${new:0:7}. Not asking whether it passed its tests"
elif [[ $(git config remote.origin.url) =~ github\.com[:/]([^/]+/[^/]+)$ ]]; then
  echo "Found ${new:0:7}"
  repository=${BASH_REMATCH[1]%.git}
  docker run --rm --interactive --entrypoint node "$tools" --no-warnings --input-type=module - \
    "${LEVI_GITHUB_API_URL:-https://api.github.com}" "$repository" "$new" "${LEVI_UPDATE_POLL_SECONDS:-15}" <"$here/tested.mjs" ||
    die "Nothing was changed. To install it anyway: levi update --untested"
else
  echo "Found ${new:0:7}. It is not from GitHub, so nobody knows whether it passed its tests"
fi
say "Backing up"
LEVI_OFFSITE=skip "$here/backup.sh"
say "Getting the new version"
# Exactly the one that was checked, even if there is a newer one by now.
git merge --ff-only "$new"
# From a new process, because this script may just have been replaced.
exec "$here/start.sh"
