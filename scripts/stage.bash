#!/usr/bin/env bash
# The stage: a real core API, a real engine and a real worker, on one machine, with no model called
# and nothing reaching a deployment (BeeverForge/beeverforge-panel#22). The browser suite's tests
# put cards on it through `/api/act/*`, as the panel does, and the panel answers what the core says.
#
#   bash scripts/stage.bash up      build it, start it, print where the API is
#   bash scripts/stage.bash down    stop everything it started and delete what it wrote
#
# WHAT IT STARTS, all of it on 127.0.0.1 and under $STAGE_DIR:
#   the core at contract/core-ref, installed with its `runtime` extra into a venv of its own;
#   the Temporal CLI at a pinned version (its checksum checked), serving a dev engine;
#   the add-on in stage/harness-scripted, a harness that calls no model;
#   two projects, `stage` and `release`, each on a throwaway git repository, on the core's local
#   tracker, board and forge, with `merge_policy: human`: a job stops at the merge gate until a
#   person merges it, and one of `release` then waits for a person to approve its production;
#   `beeverforge up`: the engine, the worker and `serve`.
# The rig (scripts/rig.bash) has no worker and no engine, so its jobs never run; the stage's do.
#
# IT REFUSES TO START with any variable of this deployment's, of an engine's, of a forge's or of a
# model provider's in the caller's environment, because one of them would reach a real deployment
# or a real credential. It names them (never their values). Start it with nothing else:
#   env -i PATH="$PATH" HOME="$HOME" bash scripts/stage.bash up
# Every command it runs itself starts from an empty environment as well, with a HOME of its own.
#
# STAGE_CORE_REF names another commit of the core than contract/core-ref (a full commit hash).
# STAGE_DIR (default ${TMPDIR:-/tmp}/panel-stage) is everything it owns; STAGE_API_PORT (18787),
# STAGE_ENGINE_PORT (17233) and STAGE_UI_PORT (18233) move the three listeners, none of them a port
# the panel, its rig or a core deployment uses by default. STAGE_PYTHON names the interpreter
# (python3, 3.12 or later).
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
core_repo=https://github.com/BeeverForge/beeverforge-oss
# The core the panel is built against: contract/core-ref, or STAGE_CORE_REF. STAGE_CORE_REF tries another commit of it, as the rig's
# BEEVERFORGE_CORE does: how a core that has not been pulled in yet is tried against the stage.
if [ -n "${STAGE_CORE_REF:-}" ]; then core_ref=$STAGE_CORE_REF; core_source="STAGE_CORE_REF"
else core_ref=$(tr -d '[:space:]' < "$here/contract/core-ref"); core_source="contract/core-ref"; fi

stage=${STAGE_DIR:-${TMPDIR:-/tmp}/panel-stage}
api_port=${STAGE_API_PORT:-18787}
engine_port=${STAGE_ENGINE_PORT:-17233}
ui_port=${STAGE_UI_PORT:-18233}
python=${STAGE_PYTHON:-python3}
project=stage

# THE ENGINE'S CLI, pinned: a release of temporalio/cli, and the checksum its release publishes
# (checksums.txt of v1.11.0). A download that does not match is deleted and refused.
temporal_version=1.11.0
temporal_sha256_amd64=aa4f18975ef08c367052549568e06f94038a6c3755c4581fa1556f5eb62fa24f
temporal_sha256_arm64=5d95ec183531597b140f330c6b0ad8be711936fec8e83cc0b4334f4a454f7bd3

# AN UPPER BOUND THE CORE DOES NOT SET YET (BeeverForge/beeverforge-oss#925), as the rig has it:
# opentelemetry-api 1.46.0 made `get_logger`'s arguments keyword-only, and the core's pinned
# fastapi passes them by position, so every route answers 500. Remove with the rig's, once
# contract/core-ref names a core that bounds it.
telemetry_bound='opentelemetry-api<1.46'

die() {
  printf 'stage: %s\n' "$*" >&2
  exit 1
}

# What a command of the stage's own is given, and nothing more: the stage's HOME (the operator
# directory, the registry and the board are resolved from it), its tools first on the PATH, and a
# proxy or a certificate bundle the machine needs to reach a package index.
# Run as: stage_run <command> [arguments]
stage_env() {
  env_args=(
    PATH="$stage/venv/bin:$stage/bin:/usr/local/bin:/usr/bin:/bin"
    HOME="$stage/home" LANG=C.UTF-8
    GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0
  )
  local name
  for name in HTTP_PROXY HTTPS_PROXY NO_PROXY http_proxy https_proxy no_proxy SSL_CERT_FILE SSL_CERT_DIR REQUESTS_CA_BUNDLE; do
    if [ -n "${!name:-}" ]; then env_args+=("$name=${!name}"); fi
  done
}

stage_run() {
  local env_args
  stage_env
  env -i "${env_args[@]}" "$@"
}

refuse_the_callers_environment() {
  local found=() name
  while IFS='=' read -r name _; do
    case $name in
      BEEVERFORGE_* | OPENFACTORY_* | TEMPORAL_* | GH_* | GITHUB_* | GIT_* | ANTHROPIC_* | OPENAI_* | CLAUDE_* | AWS_* | AZURE_* | GOOGLE_*)
        found+=("$name") ;;
    esac
  done < <(env)
  if [ "${#found[@]}" -gt 0 ]; then
    printf 'stage: these variables of this environment would reach it, and it takes none of them:\n' >&2
    printf '  %s\n' "${found[@]}" >&2
    # shellcheck disable=SC2016 # the command is shown as it is typed: the caller's shell expands it
    die 'start it from an empty environment: env -i PATH="$PATH" HOME="$HOME" bash scripts/stage.bash up'
  fi
}

port_is_free() {
  ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
}

install_the_core() {
  "$python" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)' ||
    die "$python is older than Python 3.12, which the core needs (STAGE_PYTHON names another)"
  stage_run "$python" -m venv "$stage/venv"
  stage_run pip install -q --upgrade pip
  # The core's own constraints at the same commit, as the rig has them.
  stage_run bash "$here/scripts/core-constraints.bash" "$core_ref" "$stage/core-constraints.txt"
  stage_run pip install -q -c "$stage/core-constraints.txt" \
    "beeverforge[runtime] @ git+$core_repo@$core_ref" "$telemetry_bound"
  # Two commits of the core can declare one version, and pip then keeps the one the venv holds.
  stage_run pip install -q --force-reinstall --no-deps "beeverforge @ git+$core_repo@$core_ref"
  local installed
  installed=$(stage_run python -I -c '
import importlib.metadata, json
record = importlib.metadata.distribution("beeverforge").read_text("direct_url.json") or "{}"
print(json.loads(record).get("vcs_info", {}).get("commit_id", ""))')
  [ "$installed" = "$core_ref" ] || die "the stage holds core ${installed:-of no recorded commit}, but $core_source names $core_ref"
}

install_the_engine_cli() {
  local arch sum
  case $(uname -m) in
    x86_64 | amd64) arch=amd64 sum=$temporal_sha256_amd64 ;;
    aarch64 | arm64) arch=arm64 sum=$temporal_sha256_arm64 ;;
    *) die "no Temporal CLI is pinned for $(uname -m)" ;;
  esac
  local archive="temporal_cli_${temporal_version}_linux_${arch}.tar.gz"
  mkdir -p "$stage/bin" "$stage/download"
  curl -fsSL --retry 3 -o "$stage/download/$archive" \
    "https://github.com/temporalio/cli/releases/download/v${temporal_version}/${archive}"
  if ! printf '%s  %s\n' "$sum" "$stage/download/$archive" | sha256sum -c --status; then
    rm -f "$stage/download/$archive"
    die "the Temporal CLI $temporal_version did not match its published checksum, so it was deleted"
  fi
  tar -xzf "$stage/download/$archive" -C "$stage/bin" temporal
  rm -rf "$stage/download"
}

install_the_addon() {
  # A copy, so pip's build leaves nothing in the repository.
  mkdir -p "$stage/addon"
  cp -R "$here/stage/harness-scripted/." "$stage/addon/"
  stage_run pip install -q "$stage/addon"
  stage_run beeverforge conformance-adapter harness beeverforge_scripted:build
}

make_the_deployment() {
  mkdir -p "$stage/home"
  stage_run beeverforge init --runtime local --forge local --tracker local --harness scripted \
    --channel panel --panel-local --claude-auth subscription </dev/null >/dev/null
  local env_file="$stage/home/.beeverforge/env"
  # Each listener on the port the stage chose, and every role on the scripted harness.
  sed -i \
    -e "s#^TEMPORAL_ADDRESS=.*#TEMPORAL_ADDRESS=127.0.0.1:$engine_port#" \
    -e "s#^TEMPORAL_UI_URL=.*#TEMPORAL_UI_URL=http://127.0.0.1:$ui_port#" \
    -e "s#^BEEVERFORGE_PANEL_URL=.*#BEEVERFORGE_PANEL_URL=http://127.0.0.1:$api_port#" \
    "$env_file"
  printf 'BEEVERFORGE_HARNESS_%s=scripted\n' EXECUTOR REVIEWER TECHLEAD PRODUCT >> "$env_file"

  # HOW LONG A JOB MAY RUN AT NO GATE before the core calls it stuck: 36 seconds, so a spec can see
  # one. The slowest honest pass the stage makes takes about a second. The core counts from the
  # job's start, parks included: a spec that answers a parked job has to end within the limit.
  printf 'BEEVERFORGE_STUCK_AFTER_HOURS=0.01\n' >> "$env_file"

  make_a_project "$project" ''

  # A SECOND PROJECT, `release`, whose manifest declares a production and nothing before it: a merge
  # there waits for a person's approval, and a merge on `stage` still ends at `merged`. The health
  # check the release asks is the stage's own API, and `operator` may approve it.
  make_a_project release "$(printf '%s\n' \
    'environments:' \
    '  prod:' \
    "    health_url: http://127.0.0.1:$api_port/api/v1/temporal/jobs" \
    "    url: http://127.0.0.1:$api_port/" \
    'prod_approvers: [operator]')"
  # `approver add` asks for the password twice. `setsid` leaves it no terminal to ask on, so it
  # reads the two lines it is piped.
  local said
  said=$(printf '%s\n' test-password test-password | stage_run setsid -w beeverforge approver add operator 2>&1) ||
    die "the stage's approver was not saved: $said"
}

# A project of the stage's: a repository with one commit, then the manifest the core scaffolds, its
# placeholder test command made one that passes, committed on `main` where the job reads it.
# Run as: make_a_project <name> <lines the manifest gains, or ''>
make_a_project() {
  local name=$1 extra=$2
  local repo="$stage/repos/$name"
  local manifest="$repo/.beeverforge/project.yaml"
  mkdir -p "$repo"
  git -C "$repo" init -q -b main
  git -C "$repo" config user.name stage
  git -C "$repo" config user.email stage@stage.invalid
  printf '# %s\n\nA throwaway repository for the panel'"'"'s browser suite.\n' "$name" > "$repo/README.md"
  git -C "$repo" add README.md
  git -C "$repo" commit -q -m "Start the $name project"
  stage_run beeverforge project init "$name" "$repo" >/dev/null
  sed -i 's#^  test: "python -m unittest"#  test: "true"#' "$manifest"
  grep -q '^merge_policy: human$' "$manifest" || die "the scaffolded manifest of $name does not say merge_policy: human"
  if [ -n "$extra" ]; then printf '\n%s\n' "$extra" >> "$manifest"; fi
  git -C "$repo" add .beeverforge
  git -C "$repo" commit -q -m "The $name project"
  stage_run beeverforge box prove "$name"
}

start() {
  # Not through `stage_run`: `$!` has to be the process itself (`env` and `setsid` both exec into
  # their command), and it leads a group of its own, which `down` stops whole.
  local env_args
  stage_env
  env -i "${env_args[@]}" setsid beeverforge up --panel-port "$api_port" > "$stage/up.log" 2>&1 < /dev/null &
  echo $! > "$stage/up.pid"
  local api="http://127.0.0.1:$api_port" tries=0
  # Ready is the engine connected and the worker polling: an API that answers is not yet a stage
  # whose jobs run.
  is_ready() {
    local jobs
    jobs=$(curl -fsS -m 3 "$api/api/v1/temporal/jobs" 2>/dev/null) || return 1
    [[ $jobs == *'"connected":true'* ]] && grep -q 'beeverforge worker up' "$stage/up.log"
  }
  until is_ready; do
    tries=$((tries + 1))
    kill -0 "$(cat "$stage/up.pid")" 2>/dev/null || { tail -n 40 "$stage/up.log" >&2; die 'beeverforge up exited before it was ready'; }
    [ "$tries" -le 120 ] || { tail -n 40 "$stage/up.log" >&2; die "the stage did not answer within 120 seconds at $api"; }
    sleep 1
  done
  printf '%s\n' "$api" > "$stage/api"
}

# A command of a box runs in a process group of its own, and the worker ends a stopped job's some
# seconds after the Stop (22 measured): a `down` before that would leave it running. Whatever still
# works inside the stage is ended.
end_what_works_in_the_stage() {
  local dir proc pid callers=" " up=$$
  dir=$(cd "$stage" 2>/dev/null && pwd -P) || return 0
  # Never this script, nor whoever called it, however far up: a shell may sit inside the stage.
  while [ "${up:-0}" -gt 0 ]; do
    callers+="$up "
    up=$(awk '/^PPid:/ { print $2 }' "/proc/$up/status" 2>/dev/null) || break
  done
  for proc in /proc/[0-9]*; do
    pid=${proc#/proc/}
    case $callers in *" $pid "*) continue ;; esac
    case $(readlink "$proc/cwd" 2>/dev/null) in
      "$dir"/*) kill -KILL "$pid" 2>/dev/null || true ;;
    esac
  done
}

down_unless_up() {
  local status=$?
  [ "$status" -eq 0 ] || down
}

up() {
  [ "$(uname -s)" = Linux ] || die 'it runs on Linux (on Windows, inside WSL)'
  refuse_the_callers_environment
  if [ -f "$stage/up.pid" ] && kill -0 "$(cat "$stage/up.pid")" 2>/dev/null; then
    die "a stage is already running from $stage: bash scripts/stage.bash down"
  fi
  [ ! -e "$stage" ] || die "$stage exists: bash scripts/stage.bash down removes it"
  local port
  for port in "$api_port" "$engine_port" "$ui_port"; do
    port_is_free "$port" || die "port $port is in use: STAGE_API_PORT, STAGE_ENGINE_PORT and STAGE_UI_PORT move the stage's three"
  done
  mkdir -p "$stage"
  # A stage that fails to come up leaves nothing behind it.
  trap down_unless_up EXIT
  install_the_core
  install_the_engine_cli
  install_the_addon
  make_the_deployment
  start
  trap - EXIT
  printf 'STAGE_API=%s\n' "$(cat "$stage/api")"
}

down() {
  if [ -f "$stage/up.pid" ]; then
    local pid
    pid=$(cat "$stage/up.pid")
    # `setsid` made it a group of its own: the engine, the worker and `serve` are its children.
    if kill -0 "$pid" 2>/dev/null; then
      kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
      local waited=0
      while kill -0 "$pid" 2>/dev/null && [ "$waited" -lt 20 ]; do
        sleep 1
        waited=$((waited + 1))
      done
      kill -KILL -- "-$pid" 2>/dev/null || true
    fi
  fi
  # Whatever the group left, by what only this stage's engine carries on its command line.
  pkill -f "[t]emporal server start-dev --db-filename $stage/" 2>/dev/null || true
  end_what_works_in_the_stage
  # The product role's workspace is written read-only, which `rm -rf` alone cannot empty.
  chmod -R u+w "$stage" 2>/dev/null || true
  rm -rf "$stage"
}

case ${1:-} in
  up) up ;;
  down) down ;;
  unit)
    # The harness's own unit tests, in the stage's venv (after `up`, which installs the core and the
    # harness there). Its run counts go to a directory of their own, removed afterwards.
    [ -x "$stage/venv/bin/python" ] || die "the stage has no venv: run \`up\` first"
    state=$(mktemp -d "$stage/unit.XXXXXX")
    stage_run env SCRIPTED_STATE_DIR="$state" python -B -I -m unittest discover -v -s "$here/stage/harness-scripted/tests" -t "$here/stage/harness-scripted/tests"
    code=$?
    rm -rf "$state"
    exit "$code"
    ;;
  *)
    printf 'usage: stage.bash up|down|unit\n' >&2
    exit 2
    ;;
esac
