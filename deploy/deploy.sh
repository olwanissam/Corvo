#!/usr/bin/env bash
#
# Bring this copy of the app up to the newest commit on GitHub that passed its
# checks, rebuild it and restart the service. Run every minute by
# corvo-deploy.timer, in the folder the app runs from.
#
# The new page is built beside the one being served and the two are swapped
# when it is done, so the page is whole at every moment. After the restart
# the app is asked which commit it is running (/healthz), and only that
# commit's answer counts as back up.
#
# It does nothing unless the branch on GitHub has moved. A commit is taken
# only when every run of the checking workflow for it has passed
# (.github/workflows/check.yml), so one that fails, or was never checked,
# stays out. Other workflows (the release, the look from outside) have no say:
# a site that is down must not keep out the commit that would mend it. When the build fails or the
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
#   DEPLOY_WAIT_MINUTES (20: a commit still unchecked after this long is told of),
#   DEPLOY_WORKFLOW (check.yml: the workflow whose runs decide),
#   GITHUB_TOKEN (only for a private repository, or to be asked less sparingly).

set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

# Everything is inside one function, so that the whole script has been read before any of it
# runs: an update can bring a new version of this very file while it is running.
main() {

  BRANCH=${DEPLOY_BRANCH:-master}
  SERVICE=${DEPLOY_SERVICE:-corvo}
  PORT=${DEPLOY_PORT:-5180}
  WAIT_MINUTES=${DEPLOY_WAIT_MINUTES:-20}
  WORKFLOW=${DEPLOY_WORKFLOW:-check.yml}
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

  # A commit that waits this long for its checks is being held up by something outside: said once, on Telegram too.
  # (A repository given another name once left a commit waiting for ten hours, with one line in the journal.)
  waiting() {
    if [ "$(cut -d' ' -f1 "$STATE/waiting" 2>/dev/null)" != "$want" ]; then
      echo "$want $(date +%s)" > "$STATE/waiting"
      return 0
    fi
    local since
    since=$(cut -d' ' -f2 "$STATE/waiting")
    if [ $(( $(date +%s) - since )) -ge $(( WAIT_MINUTES * 60 )) ] && [ "$(cat "$STATE/warned" 2>/dev/null)" != "$want" ]; then
      echo "$want" > "$STATE/warned"
      log "$(short "$want") has waited $WAIT_MINUTES minutes: $*"
      tell "The update to $(short "$want") ($(git log -1 --format=%s "$want")) has waited $WAIT_MINUTES minutes and is not in: $*. Still running $(short "$have"), and still looking."
    fi
    return 0
  }

  # What GitHub made of the commit: passed, pending, none (no check has started), failed with how it ended,
  # or unknown when the answer is not a list of runs at all.
  repo=$(git remote get-url origin | sed -E 's#^(https://github\.com/|git@[^:]+:)##; s#\.git$##')
  auth=()
  [ -n "${GITHUB_TOKEN:-}" ] && auth=(-H "Authorization: Bearer $GITHUB_TOKEN")
  # -L: a repository that was renamed or moved answers with its new address.
  if ! runs=$(curl -fsSL -m 20 -H 'Accept: application/vnd.github+json' "${auth[@]}" "https://api.github.com/repos/$repo/actions/runs?head_sha=$want&per_page=100"); then
    once "GitHub could not be asked about $(short "$want"); trying again"
    waiting "GitHub could not be asked about its checks"
    exit 0
  fi
  verdict=$(WORKFLOW="$WORKFLOW" node -e '
    let runs;
    try {
      runs = JSON.parse(require("fs").readFileSync(0, "utf8")).workflow_runs;
    } catch {}
    if (!Array.isArray(runs)) {
      console.log("unknown");
      process.exit(0);
    }
    /* Only the checking workflow counts, and a run that was called off for a newer one of the same commit says nothing. */
    runs = runs.filter((run) => String(run.path ?? "").split("@")[0].endsWith("/" + process.env.WORKFLOW));
    const bad = runs.filter((run) => run.status === "completed" && !["success", "skipped", "neutral"].includes(run.conclusion));
    if (bad.length > 0) console.log("failed: " + [...new Set(bad.map((run) => run.conclusion))].join(", "));
    else if (runs.length === 0) console.log("none");
    else console.log(runs.every((run) => run.status === "completed") ? "passed" : "pending");
  ' <<< "$runs")

  case "$verdict" in
    passed) ;;
    pending) once "$(short "$want") is being checked on GitHub"; waiting "its checks on GitHub are still running"; exit 0 ;;
    none) once "$(short "$want") has no checks on GitHub yet"; waiting "GitHub has started no check for it"; exit 0 ;;
    unknown) once "GitHub's answer about $(short "$want") was not a list of checks; trying again"; waiting "GitHub's answer about its checks could not be read"; exit 0 ;;
    *) reject "its checks on GitHub did not pass (${verdict#failed: })"; exit 0 ;;
  esac

  # Install what the lock file names, only when it differs from what is installed.
  install() {
    if [ ! -d node_modules ] || ! cmp -s package-lock.json "$STATE/lock"; then
      npm ci --no-audit --no-fund
      cp package-lock.json "$STATE/lock"
    fi
  }
  # Up, and running the commit named: the app says which one it started on. The old server may still
  # be the one answering for a moment after the restart, so anything else is not an answer yet.
  healthy() {
    local body
    for _ in $(seq 1 40); do
      body=$(curl -s -m 3 "http://127.0.0.1:$PORT/healthz" || true)
      case "$body" in *"\"commit\":\"$1\""*) return 0 ;; esac
      sleep 1
    done
    return 1
  }
  # Build beside the page being served, starting from a copy of it (a page opened before the update still
  # asks for the files of the build it came from), then swap. A commit from before BUILD_OUT builds in place.
  build() {
    if ! grep -q BUILD_OUT vite.config.ts; then
      npm run build
      return
    fi
    rm -rf dist.next dist.old
    if [ -d dist ]; then cp -a dist dist.next || return 1; fi
    BUILD_OUT=dist.next npm run build || return 1
    if [ -d dist ]; then mv dist dist.old || return 1; fi
    mv dist.next dist || return 1
    rm -rf dist.old
  }
  back() {
    log "going back to $(short "$have")"
    git reset --quiet --hard "$have"
    install && build && systemctl --user restart "$SERVICE" || log "the earlier commit could not be brought back up by itself"
    systemctl --user try-restart "$SERVICE-hello" 2>/dev/null || true
    systemctl --user try-restart "$SERVICE-demo" 2>/dev/null || true
    reject "$*"
    exit 1
  }

  log "taking $(short "$want"): $(git log -1 --format=%s "$want")"
  git merge --quiet --ff-only "$want"
  install || back "what it needs could not be installed"
  build || back "it did not build"
  systemctl --user restart "$SERVICE"
  healthy "$want" || back "the app did not come back up with it"
  # The public door for visitors and the demo page, where they are installed, run the same code and are restarted with it.
  systemctl --user try-restart "$SERVICE-hello" 2>/dev/null || true
  systemctl --user try-restart "$SERVICE-demo" 2>/dev/null || true
  echo "$want" > "$STATE/deployed"
  rm -f "$STATE/said"
  log "running $(short "$want")"
  # A change to the database is run by hand (supabase/migrations), so an update that brings one says so.
  migrations=$(git diff --name-only --diff-filter=A "$have" "$want" -- supabase/migrations | sed 's#.*/##' | paste -sd, - | sed 's/,/, /g')
  todo=""
  if [ -n "$migrations" ]; then
    todo="
It brings a change to the database, to be run by hand: $migrations."
    log "brings a change to the database to run by hand: $migrations"
  fi
  # What went in, oldest first: one line for a single commit, a list for several.
  count=$(git rev-list --count "$have..$want")
  if [ "$count" = 1 ]; then
    tell "Updated and running again: $(git log -1 --format=%s "$want") ($(short "$want")).$todo"
  else
    tell "Updated and running again with $count changes, now at $(short "$want"):
$(git log --reverse --format='- %s' "$have..$want" | head -20)$todo"
  fi
}

main "$@"
exit
