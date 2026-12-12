#!/usr/bin/env bash
# Has apt read Ubuntu's own archive and nothing else for the rest of a CI job, so a source the
# runner carries and the panel does not use cannot fail Chromium's install (#251). As root, before
# `npx playwright install --with-deps chromium`:
#
#   sudo bash scripts/apt-archive-only.bash [apt's configuration directory, /etc/apt]
#
# WHY. On Linux `--with-deps` runs `apt-get update`, which reads every source on the runner. On 11
# December 2026 packages.microsoft.com answered 403 to an ubuntu-26.04 runner; apt called that
# source "no longer signed" and exited 100, and the `image` job failed before it tested anything
# (run 48889384543, attempt 1). It is the only "Install Chromium" failure in the 299 attempts of
# ci.yml from 17 November to 11 December 2026, and its re-run passed.
#
# WHY NOT RETRY. Every package Playwright installs for Chromium comes from Ubuntu's archive: all 27
# that the re-run fetched did. So the other sources are left out, and nothing about them can fail
# the job, however long it lasts. Retrying would not have covered it. apt 3.2.1 on Ubuntu 26.04
# asked a source that answered 403 once and did not ask again. A retry would ask the same server
# from the same runner.
#
# HOW. A file in apt.conf.d points apt at a directory holding a copy of the archive's own sources
# file, ubuntu.sources since Ubuntu 24.04, and nothing else. Every apt-get reads that file whatever
# its environment, including the one Playwright runs through sudo. The runner's own source files
# are left as they are. A failure of Ubuntu's archive still fails the install, in apt's words, and
# a failure of Chromium's download still fails it in Playwright's.
set -euo pipefail

etc="${1:-/etc/apt}"
archive="$etc/sources.list.d/ubuntu.sources"
only="$etc/sources.archive-only.d"
conf="$etc/apt.conf.d/99-archive-only"

# A runner that keeps the archive somewhere else is a change to look at. Installing from no source
# at all would fail later, as "Unable to locate package", which names the wrong cause.
if ! grep -qisE '^URIs:' "$archive"; then
  echo "::error title=apt's sources::$archive names no Ubuntu archive, so Chromium's dependencies would have nowhere to come from. Find the file in $etc/sources.list.d or $etc/sources.list that names the archive, and have scripts/apt-archive-only.bash keep that one." >&2
  exit 1
fi

rm -rf "$only"
mkdir -p "$only"
cp "$archive" "$only/"
# SourceList names a file that does not exist: apt reads that one-line list before the directory,
# and the runner's own sources.list may name any source.
cat >"$conf" <<EOF
// scripts/apt-archive-only.bash (#251): apt reads Ubuntu's archive only, for the rest of this job.
Dir::Etc::SourceList "$only/sources.list";
Dir::Etc::SourceParts "$only";
EOF

left=()
for file in "$etc/sources.list" "$etc"/sources.list.d/*; do
  [ "$file" = "$archive" ] && continue
  # A file of comments only, as the runner's sources.list is, names no source.
  if [ -f "$file" ] && grep -qsvE '^[[:space:]]*(#|$)' "$file"; then left+=("${file#"$etc"/}"); fi
done
echo "apt reads ${archive#"$etc"/} only, for the rest of this job. Left out: ${left[*]:-nothing}."
