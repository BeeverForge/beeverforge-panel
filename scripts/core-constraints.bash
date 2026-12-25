#!/usr/bin/env bash
# Writes the core's constraints.txt, as one commit of the core has it, to a file:
#
#   core-constraints.bash <full commit hash> <file to write>
#
# BY GIT, AND NOT FROM raw.githubusercontent.com (BeeverForge/beeverforge-panel#494). Every CI job
# that installs the core asked that host for this one file, about ten of them in the same minutes
# after a push, and when it answered 429 the job ended before any check had run. pip already gets
# the core itself by git from github.com, so the file comes the same way. A refused fetch is tried
# again after a wait; one that keeps being refused fails, with git's own answer above the sentence
# that names the file.
#
# scripts/rig.bash and scripts/stage.bash both call it. CORE_CONSTRAINTS_WAIT (10) is the first
# wait in seconds; the second is three times it.
set -euo pipefail

core_repo=https://github.com/BeeverForge/beeverforge-oss
ref=${1:?the commit of the core}
out=${2:?the file to write}
wait=${CORE_CONSTRAINTS_WAIT:-10}

clone=$(mktemp -d)
trap 'rm -rf "$clone"' EXIT
git -C "$clone" init -q

tries=3
for ((try = 1; try <= tries; try++)); do
  if GIT_TERMINAL_PROMPT=0 git -C "$clone" fetch -q --depth 1 "$core_repo" "$ref"; then
    git -C "$clone" show "FETCH_HEAD:constraints.txt" > "$out"
    exit 0
  fi
  [ "$try" -lt "$tries" ] || break
  printf 'constraints.txt of core %s was not fetched (try %s of %s): again in %s s\n' "$ref" "$try" "$tries" "$wait" >&2
  sleep "$wait"
  wait=$((wait * 3))
done
printf 'constraints.txt of core %s could not be fetched from %s in %s tries: git says why above\n' "$ref" "$core_repo" "$tries" >&2
exit 1
