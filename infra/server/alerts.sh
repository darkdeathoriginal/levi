#!/usr/bin/env bash
# Messages when something is wrong: levi alerts [setup | test]
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
# shellcheck source=common.sh
. "$here/common.sh"

# Replaces a setting in infra/.env, or adds it.
change() {
  local new
  new=$(mktemp "$infra/.env.XXXXXX")
  { grep -v "^$1=" "$infra/.env" || true; } >"$new"
  printf '%s=%s\n' "$1" "$2" >>"$new"
  mv "$new" "$infra/.env"
}

case ${1:-} in
  setup)
    umask 077
    echo "Levi sends its messages through a Telegram bot of your own:"
    echo "  1. Open https://t.me/BotFather in Telegram and send /newbot."
    echo "  2. Choose a name, and a username that ends with \"bot\"."
    echo "  3. BotFather answers with a token. Paste it here. Do not use a bot that another program uses."
    echo
    read -rsp "Token (it is not shown): " token
    echo
    [[ $token =~ ^[0-9]+:[0-9A-Za-z_-]{30,}$ ]] || die "That is not the token of a bot"
    chat=$(compose exec -T worker node apps/worker/src/telegram-setup.ts <<<"$token") || die "Nothing was changed"
    [[ $chat =~ ^[0-9]+$ ]] || die "Telegram did not name the chat"
    change LEVI_TELEGRAM_TOKEN "$token"
    change LEVI_TELEGRAM_CHAT "$chat"
    say "Starting Levi's worker with it. Apps keep running"
    compose up --detach --no-build --wait worker
    compose exec -T worker node apps/worker/src/alert-test.ts
    ;;
  test) compose exec -T worker node apps/worker/src/alert-test.ts ;;
  *) die "Usage: levi alerts [setup | test]" ;;
esac
