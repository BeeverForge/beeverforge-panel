#!/usr/bin/env bash
# The image's vulnerability scan (PANEL-22): an image of the panel has no HIGH or CRITICAL
# vulnerability that has a fix. CI scans the image every pull request and every push to main build;
# the release scans each architecture it is about to publish, before it signs in to the registry
# (docs/IMAGE.md, "The scan"; docs/RELEASING.md).
#
#   bash scripts/image-scan.bash <image>                      an image this machine's Docker holds
#   bash scripts/image-scan.bash <reference> <platform>...    read from its registry, one platform at a time
#
# Exit status: 0, nothing found; 3, a vulnerability with a fix in at least one of them; any other,
# a scan did not finish, and nothing was judged (that outweighs a finding).
#
# It runs on Linux, on x86_64 or aarch64: the two Trivy is pinned for here.
#
# TRIVY IS PINNED, by its version and by the SHA-256 of its release's archive, and no other runs: not a
# `trivy` on the PATH, not a download whose checksum differs. The checksums are the ones the build
# provenance of Trivy's own release attests:
#
#   gh attestation verify trivy_<version>_Linux-64bit.tar.gz --repo aquasecurity/trivy
#
# To move it, change the version and both checksums together, from archives verified so.
#
# NOTHING IS IGNORED, and nothing of the caller's changes what a finding is. Trivy runs in an empty
# directory, so it reads no `.trivyignore` and no `trivy.yaml` of a checkout, and with no TRIVY_
# variable of the environment's, which are its flags under another name. A finding is fixed in the
# image, never listed away (docs/IMAGE.md, "When the scan fails").
#
# NOR IS IT HANDED A CREDENTIAL. Trivy is given only the variables of KEEP the caller has, and no
# other: not the means a job with `id-token: write` holds to ask for the workflow's identity
# (ACTIONS_ID_TOKEN_REQUEST_*), not a token, not a secret a step set. That hands it nothing; it fences
# nothing in: a program a job runs can reach what the job holds by other ways (on GitHub's runners
# the job's user has sudo and Docker). What makes this Trivy one to run is the pin. Its download and
# the check of it are the machine's own curl, sha256sum and tar, and keep the script's environment.
set -euo pipefail

TRIVY_VERSION=0.77.0
TRIVY_SHA256_LINUX_64BIT=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6
TRIVY_SHA256_LINUX_ARM64=fd74c0251b136a68532f1cdbe38c3a52c2da1b4f11b0b81f643babfbc36ca595

# What a finding is. Trivy's status for one is 3 here, so that it is told apart from a scan that did
# not finish, for which Trivy says 1.
FINDING=3
ASK=(image --scanners vuln --severity "HIGH,CRITICAL" --ignore-unfixed --exit-code "$FINDING" --no-progress)

# What Trivy needs of the environment, when the caller has it. To read an image from a registry by
# its digest, as the release does, or from the runner's Docker, as CI does, it needs none: HOME (or
# XDG_CACHE_HOME) keeps its database where it usually is; without either, its 1.9 GB go to TMPDIR,
# or /tmp. The rest is for a machine whose Docker, network or certificates are named by the
# environment: which Docker holds the image, the proxies, the certificate authorities; and PATH, for
# a Docker credential helper.
KEEP=(PATH HOME XDG_CACHE_HOME TMPDIR
  DOCKER_HOST DOCKER_CONTEXT DOCKER_CONFIG DOCKER_CERT_PATH DOCKER_TLS_VERIFY
  HTTPS_PROXY HTTP_PROXY NO_PROXY https_proxy http_proxy no_proxy SSL_CERT_FILE SSL_CERT_DIR)

work=""
trivy=""

install_trivy() {
  local archive sha256
  case "$(uname -s)/$(uname -m)" in
    Linux/x86_64) archive=Linux-64bit sha256=$TRIVY_SHA256_LINUX_64BIT ;;
    Linux/aarch64 | Linux/arm64) archive=Linux-ARM64 sha256=$TRIVY_SHA256_LINUX_ARM64 ;;
    *)
      echo "::error title=The scan did not run::Trivy is pinned here for Linux on x86_64 and on aarch64, and this is $(uname -s) on $(uname -m)." >&2
      return 1
      ;;
  esac
  local url="https://github.com/aquasecurity/trivy/releases/download/v$TRIVY_VERSION/trivy_${TRIVY_VERSION}_$archive.tar.gz"
  curl -fsSL --retry 3 -o "$work/trivy.tar.gz" "$url"
  if ! printf '%s  %s\n' "$sha256" "$work/trivy.tar.gz" | sha256sum --check --status; then
    echo "::error title=The scan did not run::$url is not the archive pinned in scripts/image-scan.bash (SHA-256 $sha256), and nothing in it was run." >&2
    return 1
  fi
  tar -xzf "$work/trivy.tar.gz" -C "$work" trivy
  trivy=$work/trivy
}

# <argument>...: the pinned Trivy, in an empty directory, with KEEP of the environment alone.
run_trivy() {
  local name given=()
  for name in "${KEEP[@]}"; do
    if [ -n "${!name+set}" ]; then given+=("$name=${!name}"); fi
  done
  (cd "$work/empty" && env -i "${given[@]}" "$trivy" "$@")
}

# <image> [<platform>]: Trivy's status for it.
scan() {
  local ask=("${ASK[@]}") what=$1
  if [ -n "${2:-}" ]; then
    ask+=(--image-src remote --platform "$2")
    what="$1 ($2)"
  fi
  local status=0
  run_trivy "${ask[@]}" -- "$1" || status=$?
  if [ "$status" -eq "$FINDING" ]; then
    echo "::error title=$what has a vulnerability with a fix::Trivy lists it above. docs/IMAGE.md (When the scan fails) says what to do; nothing is published with one."
  elif [ "$status" -ne 0 ]; then
    echo "::error title=The scan of $what did not finish::Trivy stopped with status $status before it judged the image; its log is above. A scan that did not finish is no pass."
  fi
  return "$status"
}

main() {
  if [ $# -lt 1 ] || [ -z "$1" ]; then
    echo "usage: bash scripts/image-scan.bash <image> [<platform>...]" >&2
    return 2
  fi
  local image=$1
  shift
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  mkdir "$work/empty"
  install_trivy

  local status=0 found=0 unfinished=0 platform
  if [ $# -eq 0 ]; then
    scan "$image" || status=$?
    if [ "$status" -eq "$FINDING" ]; then found=1; elif [ "$status" -ne 0 ]; then unfinished=1; fi
  else
    # Every platform is scanned, whatever the first one found, so one run names them all.
    for platform; do
      status=0
      scan "$image" "$platform" || status=$?
      if [ "$status" -eq "$FINDING" ]; then found=1; elif [ "$status" -ne 0 ]; then unfinished=1; fi
    done
  fi
  # Which Trivy judged, and with the advisories of which day.
  run_trivy --version
  if [ "$unfinished" -eq 1 ]; then return 1; fi
  if [ "$found" -eq 1 ]; then return "$FINDING"; fi
  return 0
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
