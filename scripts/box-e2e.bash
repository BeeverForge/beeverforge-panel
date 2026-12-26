#!/usr/bin/env bash
# CI's `stage` job (.github/workflows/ci.yml) as one command, for a Linux box such as the factory's:
# the production panel, the stage (scripts/stage.bash), then Playwright. It exits with Playwright's
# verdict and leaves nothing of the stage or of the preview running, so a second run in the same
# container starts cleanly. Vite's preview serves the panel, not its image: a box has no Docker.
#
#   bash scripts/box-e2e.bash                            the whole suite
#   bash scripts/box-e2e.bash e2e/stage/<name>.spec.ts   only the specs given (any `playwright test` argument)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# A path that names no spec is refused before anything starts. Playwright fails only when nothing it
# was given matches: beside a path that does, it would leave this one out and pass.
specs=$(printf '%s\n' "$PWD"/e2e/stage/*.spec.ts)
for arg in "$@"; do
  case "$arg" in
    -*) continue ;;
    e2e/* | ./e2e/* | *.spec.ts | *.spec.ts:*) ;;
    *) continue ;;
  esac
  # As Playwright reads it: a pattern on the whole path, without the line a spec may end with.
  path=$(sed -E 's/(:[0-9]+){1,2}$//' <<<"$arg")
  if grep -qiE -- "$path" <<<"$specs"; then continue; fi
  echo "box-e2e.bash: $arg names no browser spec. They are all in e2e/stage/ now." >&2
  moved="e2e/stage/$(basename -- "$path")"
  if [ -f "$moved" ]; then echo "This one is $moved" >&2; else echo "ls e2e/stage lists them." >&2; fi
  exit 2
done

# A stage of its own for this run, never one a developer keeps up. The stage makes the directory
# itself, and refuses one that exists.
work=$(mktemp -d "${TMPDIR:-/tmp}/panel-stage-e2e.XXXXXX")
export STAGE_DIR="$work/stage"

# Every step runs whatever the one before it did, and none changes the verdict the script ends with.
stop_all() {
  bash scripts/stage.bash down || echo "box-e2e.bash: the stage did not stop cleanly" >&2
  # This run's preview alone, by its port (scripts/ci-stage.mjs): another may stand in front of a
  # stage somebody keeps up. The brackets keep pkill from matching its own command line.
  pkill -f "[v]ite.js preview .*--port ${STAGE_PANEL_PORT:-14173} " || true
  rm -rf "$work" || echo "box-e2e.bash: $work is left behind" >&2
}
trap stop_all EXIT

# Nothing to do when the image already holds this revision (the factory's box does).
npx playwright install --only-shell chromium
# The suite runs against the production build; the build gate's order is not relied on.
npx vite build
node scripts/ci-stage.mjs "$@"
