#!/bin/sh
# Traefik calls this as: dns-hook.sh present|cleanup NAME VALUE
set -eu
case $1 in
  present) wget -qO- --post-data "{\"host\":\"$2\",\"value\":\"$3\"}" http://challtestsrv:8055/set-txt ;;
  cleanup) wget -qO- --post-data "{\"host\":\"$2\"}" http://challtestsrv:8055/clear-txt ;;
esac
