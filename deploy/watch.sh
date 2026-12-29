#!/usr/bin/env bash
#
# Is the app answering? Run every minute by corvo-watch.timer, in the folder the
# app runs from. It asks the app itself and, when WATCH_URL is set, the address
# it is reached at from outside, which also covers the proxy and the certificate.
#
# One miss means nothing: a restart for an update takes a few seconds. After
# three in a row the owner is told on Telegram (deploy/tell.ts, which needs
# only the bot's token, not the app), and if the service is running but not
# answering it is restarted once. They are told again every hour it stays
# down, and once more when it answers again.
#
# This runs on the same machine as the app, so it cannot say that the machine
# itself is off or cut off from the internet. That takes a check from outside.
#
# Where the public door for visitors is installed (the service named after
# the app's, with -hello), it is looked at too, and at its own public address
# when HELLO_WATCH_URL is set. The demo page (-demo) is looked at in the same
# way, at its own public address when DEMO_WATCH_URL is set.
#
# Settings, all optional: DEPLOY_SERVICE (corvo), DEPLOY_PORT (5180),
# WATCH_URL (the public address, such as https://assistant.example.com),
# HELLO_PORT (5181), HELLO_WATCH_URL (the door's public address),
# DEMO_PORT (5182), DEMO_WATCH_URL (the demo page's public address).

set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

SERVICE=${DEPLOY_SERVICE:-corvo}
PORT=${DEPLOY_PORT:-5180}
STATE=.deploy
MISSES=$STATE/misses
TOLD=$STATE/told-down
SINCE=$STATE/down-since
mkdir -p "$STATE"

tell() { node --env-file-if-exists=.env deploy/tell.ts "$*" || true; }
# Signed out it answers 401, which is as good as 200 here.
answers() {
  local code
  code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$1" || true)
  [ "$code" = 200 ] || [ "$code" = 401 ]
}

wrong=""
# The service to restart once if it is running but silent; none when the trouble lies outside it.
unit=""
if ! answers "http://127.0.0.1:$PORT/api/items"; then
  wrong="the app is not answering on this machine"
  unit=$SERVICE
elif [ -n "${WATCH_URL:-}" ] && ! answers "${WATCH_URL%/}/api/items"; then
  wrong="the app is running, but its public address is not answering"
elif systemctl --user is-enabled --quiet "$SERVICE-hello" 2>/dev/null && ! answers "http://127.0.0.1:${HELLO_PORT:-5181}/healthz"; then
  wrong="the public door for visitors is not answering"
  unit=$SERVICE-hello
elif systemctl --user is-enabled --quiet "$SERVICE-hello" 2>/dev/null && [ -n "${HELLO_WATCH_URL:-}" ] && ! answers "${HELLO_WATCH_URL%/}/healthz"; then
  wrong="the public door for visitors is running, but its public address is not answering"
elif systemctl --user is-enabled --quiet "$SERVICE-demo" 2>/dev/null && ! answers "http://127.0.0.1:${DEMO_PORT:-5182}/healthz"; then
  wrong="the demo page is not answering"
  unit=$SERVICE-demo
elif systemctl --user is-enabled --quiet "$SERVICE-demo" 2>/dev/null && [ -n "${DEMO_WATCH_URL:-}" ] && ! answers "${DEMO_WATCH_URL%/}/healthz"; then
  wrong="the demo page is running, but its public address is not answering"
fi

if [ -z "$wrong" ]; then
  if [ -f "$TOLD" ]; then
    minutes=$(( ($(date +%s) - $(cat "$SINCE" 2>/dev/null || date +%s)) / 60 + 1 ))
    tell "Corvo is answering again, after about $minutes minute$([ "$minutes" = 1 ] || echo s)."
    echo "[watch] answering again"
  fi
  rm -f "$MISSES" "$TOLD" "$SINCE"
  exit 0
fi

misses=$(( $(cat "$MISSES" 2>/dev/null || echo 0) + 1 ))
echo "$misses" > "$MISSES"
[ "$misses" = 1 ] && date +%s > "$SINCE"
echo "[watch] $wrong (minute $misses)"

if [ "$misses" = 3 ]; then
  touch "$TOLD"
  state=$(systemctl --user is-active "${unit:-$SERVICE}" 2>/dev/null || true)
  did=""
  # Running yet silent is a hang, which the service's own restart-on-exit does not catch.
  if [ -n "$unit" ] && [ "$state" = active ]; then
    systemctl --user restart "$unit" && did=" I restarted it; you will hear when it answers again."
  fi
  tell "Corvo is not online: $wrong, for 3 minutes now. The service is ${state:-unknown}.$did"
elif [ "$misses" -gt 3 ] && [ $(( (misses - 3) % 60 )) = 0 ]; then
  hours=$(( misses / 60 ))
  tell "Corvo is still not online after $hours hour$([ "$hours" = 1 ] || echo s): $wrong."
fi
