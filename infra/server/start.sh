#!/usr/bin/env bash
# Builds and starts this version of Levi.
set -euo pipefail
# shellcheck source=common.sh
. "$(dirname "$(readlink -f "$0")")/common.sh"

say "Building Levi (the first time takes several minutes)"
# One after another: together they need more memory than a small server has.
compose build worker
compose build web
compose --profile cli build cli
say "Starting"
compose up --detach --wait
# The images that were just replaced.
docker image prune --force >/dev/null
echo "Levi is running"
