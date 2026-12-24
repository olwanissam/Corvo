#!/usr/bin/env bash
#
# Bring this copy of the app up to the newest commit on GitHub that passed its
# checks, rebuild it and restart the service. Run every minute by
# corvo-deploy.timer, in the folder the app runs from.
#
# It does nothing unless the branch on GitHub has moved. A commit is taken
# only when every check GitHub ran for it has passed (.github/workflows), so
# one that fails, or was never checked, stays out. When the build fails or the
# app does not come back up, the copy returns to the commit it was on, that
# commit is restarted, and the new one is not tried again; the next push is.
# Each update that goes in, and each that does not, is told on Telegram when
# the bot is set up, and always logged:
#
#   journalctl --user -u corvo-deploy -n 50
#
# The server asks GitHub; GitHub never reaches the server, and holds no secret
# of it. Settings, all optional, from the unit or the shell:
#   DEPLOY_BRANCH (master), DEPLOY_SERVICE (corvo), DEPLOY_PORT (5180),
#   GITHUB_TOKEN (only for a private repository, or to be asked less sparingly).

set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

# Everything is inside one function, so that the whole script has been read before any of it
# runs: an update can bring a new version of this very file while it is running.
main() {

  BRANCH=${DEPLOY_BRANCH:-master}
  SERVICE=${DEPLOY_SERVICE:-corvo}
  PORT=${DEPLOY_PORT:-5180}
  STATE=.deploy
  mkdir -p "$STATE"

  log() { echo "[deploy] $*"; }
  # Said once, not every minute, while it stays true.
  once() {
    [ "$(cat "$STATE/said" 2>/dev/null)" = "$*" ] && return
    echo "$*" > "$STATE/said"
    log "$*"
  }
  tell() { node --env-file-if-exists=.env deploy/tell.ts "$*" || true; }
  short() { git rev-parse --short "$1"; }

  git fetch --quiet origin "$BRANCH"
  want=$(git rev-parse "origin/$BRANCH")
  have=$(git rev-parse HEAD)
  [ "$want" = "$have" ] && exit 0
  [ "$(cat "$STATE/rejected" 2>/dev/null)" = "$want" ] && exit 0

  reject() {
    echo "$want" > "$STATE/rejected"
    log "$*"
    tell "The update to $(short "$want") ($(git log -1 --format=%s "$want")) did not go in: $*. Still running $(short "$have")."
  }

  if ! git merge-base --is-ancestor "$have" "$want"; then
    reject "it does not follow from the commit running here, so it was left alone"
    exit 1
  fi

  # What GitHub made of the commit: passed, pending, none (no check has started), or failed with the names.
  repo=$(git remote get-url origin | sed -E 's#^(https://github\.com/|git@[^:]+:)##; s#\.git$##')
  auth=()
  [ -n "${GITHUB_TOKEN:-}" ] && auth=(-H "Authorization: Bearer $GITHUB_TOKEN")
  if ! runs=$(curl -fsS -m 20 -H 'Accept: application/vnd.github+json' "${auth[@]}" "https://api.github.com/repos/$repo/commits/$want/check-runs?per_page=100"); then
    once "GitHub could not be asked about $(short "$want"); trying again"
    exit 0
  fi
  verdict=$(node -e '
    const runs = JSON.parse(require("fs").readFileSync(0, "utf8")).check_runs ?? [];
    const bad = runs.filter((run) => run.status === "completed" && !["success", "skipped", "neutral"].includes(run.conclusion));
    if (bad.length > 0) console.log("failed: " + bad.map((run) => run.name).join(", "));
    else if (runs.length === 0) console.log("none");
    else console.log(runs.every((run) => run.status === "completed") ? "passed" : "pending");
  ' <<< "$runs")

  case "$verdict" in
    passed) ;;
    pending) once "$(short "$want") is being checked on GitHub"; exit 0 ;;
    none) once "$(short "$want") has no checks on GitHub yet"; exit 0 ;;
    *) reject "its checks on GitHub did not pass (${verdict#failed: })"; exit 0 ;;
  esac

  # Install what the lock file names, only when it differs from what is installed.
  install() {
    if [ ! -d node_modules ] || ! cmp -s package-lock.json "$STATE/lock"; then
      npm ci --no-audit --no-fund
      cp package-lock.json "$STATE/lock"
    fi
  }
  # Up, and answering: signed out it answers 401, which is as good as 200 here.
  healthy() {
    for _ in $(seq 1 40); do
      code=$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://127.0.0.1:$PORT/api/items" || true)
      if [ "$code" = 200 ] || [ "$code" = 401 ]; then return 0; fi
      sleep 1
    done
    return 1
  }
  back() {
    log "going back to $(short "$have")"
    git reset --quiet --hard "$have"
    install && npm run build && systemctl --user restart "$SERVICE" || log "the earlier commit could not be brought back up by itself"
    systemctl --user try-restart "$SERVICE-hello" 2>/dev/null || true
    reject "$*"
    exit 1
  }

  log "taking $(short "$want"): $(git log -1 --format=%s "$want")"
  git merge --quiet --ff-only "$want"
  install || back "what it needs could not be installed"
  npm run build || back "it did not build"
  systemctl --user restart "$SERVICE"
  healthy || back "the app did not come back up with it"
  # The public door for visitors, where it is installed, runs the same code and is restarted with it.
  systemctl --user try-restart "$SERVICE-hello" 2>/dev/null || true
  echo "$want" > "$STATE/deployed"
  rm -f "$STATE/said"
  log "running $(short "$want")"
  # What went in, oldest first: one line for a single commit, a list for several.
  count=$(git rev-list --count "$have..$want")
  if [ "$count" = 1 ]; then
    tell "Updated and running again: $(git log -1 --format=%s "$want") ($(short "$want"))."
  else
    tell "Updated and running again with $count changes, now at $(short "$want"):
$(git log --reverse --format='- %s' "$have..$want" | head -20)"
  fi
}

main "$@"
exit
