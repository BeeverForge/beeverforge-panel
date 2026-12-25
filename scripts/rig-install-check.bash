#!/usr/bin/env bash
# `rig.bash install` over a venv holding an earlier core ends with the core contract/core-ref
# names. Both commits declare one version, which is when pip by itself keeps the earlier one (#38).
# It runs the real script, from a copy with a core-ref of its own, in a venv it makes and removes,
# so the contributor's rig and checkout are left alone.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
# A core before the pinned one that declares the same version (0.3.17.dev0): the commit that
# declared it (core #1544). Name another when the pin moves to a version this one does not declare.
earlier=35a01414a26ced2a087afde274f8db06299c5f2b
pinned=$(tr -d '[:space:]' < "$here/contract/core-ref")

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/scripts" "$work/contract"
cp "$here/scripts/rig.bash" "$here/scripts/core-constraints.bash" "$work/scripts/"
export PANEL_VENV="$work/venv" PANEL_RIG="$work/rig"
unset BEEVERFORGE_CORE

# Installs the core at $1 and leaves the version it declares in $version.
install_core() {
  local held
  printf '%s\n' "$1" > "$work/contract/core-ref"
  bash "$work/scripts/rig.bash" install
  # Read here too, so this check does not rest on the script judging itself.
  read -r held version <<< "$("$PANEL_VENV/bin/python" -I -c '
import importlib.metadata, json
core = importlib.metadata.distribution("beeverforge")
print(json.loads(core.read_text("direct_url.json"))["vcs_info"]["commit_id"], core.version)')"
  if [ "$held" != "$1" ]; then
    printf 'installing core %s left the venv holding %s\n' "$1" "$held" >&2
    exit 1
  fi
}

install_core "$earlier"
earlier_version=$version
install_core "$pinned"
if [ "$earlier_version" != "$version" ]; then
  printf 'the two cores declare %s and %s, so pip moves between them unaided and this proves nothing: name an earlier commit that declares %s\n' \
    "$earlier_version" "$version" "$version" >&2
  exit 1
fi
"$PANEL_VENV/bin/pip" check
printf 'the rig moved from core %s to %s\n' "$earlier" "$pinned"
