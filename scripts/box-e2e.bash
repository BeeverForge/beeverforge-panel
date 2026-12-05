#!/usr/bin/env bash
# CI's e2e job (.github/workflows/ci.yml, job `e2e`) as one command, for a Linux box such as the
# factory's: the rig's install, the rig, its seed, the simulator, the production panel, then
# Playwright. It exits with Playwright's verdict and leaves no rig, simulator or preview running,
# so a second run in the same container starts cleanly.
#
#   bash scripts/box-e2e.bash                     the whole suite
#   bash scripts/box-e2e.bash e2e/nav.spec.ts     only the specs given (any `playwright test` argument)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# A rig of its own for this run, never a developer's ~/.panel-rig.
PANEL_RIG=$(mktemp -d "${TMPDIR:-/tmp}/panel-rig-e2e.XXXXXX")
export PANEL_RIG

stop_all() {
  bash scripts/rig.bash stop
  # The brackets keep pkill from matching its own command line.
  pkill -f '[s]im/server.ts' || true
  pkill -f '[v]ite.js preview' || true
  rm -rf "$PANEL_RIG"
}
trap stop_all EXIT

# Nothing to do when the image already holds this revision (the factory's box does).
npx playwright install --only-shell chromium
# The suite runs against the production build; the build gate's order is not relied on.
npx vite build
node scripts/ci-e2e.mjs "$@"
