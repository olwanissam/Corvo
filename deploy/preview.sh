#!/usr/bin/env bash
#
# Keep a preview of work in progress up to date: whenever the checkout this
# file is in has a new commit, rebuild it and restart the services that show
# it. Run every minute by corvo-preview-deploy.timer.
#
# The preview runs from the checkout the work is done in, so most new commits
# are made right here. Commits pushed to the branch from somewhere else are
# taken too, when they follow from the one here and no file here is changed.
# Nothing waits for GitHub's checks: a preview is for looking at, and what it
# shows is not live. A build that fails leaves the preview as it was and is
# not tried again until the next commit.
#
#   journalctl --user -u corvo-preview-deploy -n 50
#
# Settings, optional: PREVIEW_SERVICES, the systemd user services to restart
# (corvo-preview-app, corvo-preview and corvo-preview-demo unless set).

set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

main() {
  STATE=.deploy
  mkdir -p "$STATE"
  SERVICES=${PREVIEW_SERVICES:-corvo-preview-app corvo-preview corvo-preview-demo}
  log() { echo "[preview] $*"; }

  branch=$(git symbolic-ref --quiet --short HEAD) || exit 0
  if git fetch --quiet origin "$branch" 2>/dev/null; then
    theirs=$(git rev-parse FETCH_HEAD)
    if [ "$theirs" != "$(git rev-parse HEAD)" ] && git merge-base --is-ancestor HEAD "$theirs" && [ -z "$(git status --porcelain --untracked-files=no)" ]; then
      git merge --quiet --ff-only "$theirs" && log "took $(git rev-parse --short HEAD) from GitHub"
    fi
  fi

  head=$(git rev-parse HEAD)
  [ "$(cat "$STATE/preview" 2>/dev/null)" = "$head" ] && exit 0
  # Written first: a commit that does not build is not built again every minute.
  echo "$head" > "$STATE/preview"

  log "building $(git rev-parse --short HEAD): $(git log -1 --format=%s)"
  if [ ! -d node_modules ] || { [ -f "$STATE/preview-lock" ] && ! cmp -s package-lock.json "$STATE/preview-lock"; }; then
    npm ci --no-audit --no-fund
  fi
  cp package-lock.json "$STATE/preview-lock"
  npm run build
  for service in $SERVICES; do
    systemctl --user try-restart "$service" 2>/dev/null || true
  done
  log "showing $(git rev-parse --short HEAD)"
}

main "$@"
exit
