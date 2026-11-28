# Simulator contract checks

`npm test`, already run by CI, validates selected simulator views against the schemas in
`contract/`. It drives the actual `Factory` through each scripted outcome, without an engine or
network, and checks the engine, floor, inbox, decisions, journal and job-detail views at each
step. It also starts the actual simulator against a private local rig double and checks selected
HTTP responses and their deprecated aliases, both SSE streams and the floor socket. It sends and
refuses a real decision answer, validating the reads before and after it. The product socket has
its own live conversation test. Lifecycle tests also check the views after decisions, retries,
skips, merge-gate answers, production approval and stopping a wedged job. A changed schema is
read from `contract/` on the next run; there is no copied model in the test. A source guard checks
that each versioned read registered in `sim/server.ts` has a transport test.

The event schema describes a future envelope. The pinned core's
[`docs/reference/the-front-end-api.md`](https://github.com/BeeverForge/beeverforge-oss/blob/9b83236dd1f98a7e32f03756fd4df843c20428c8/docs/reference/the-front-end-api.md#4-streams)
explains how to map today's wire frames into it. The test uses that mapping only for validation;
it does not change what the simulator sends.

## Scope still missing

This is **not** complete coverage of issue #5. The transport tests do not cover every response,
refusal, socket frame or state reached after answering a gate. Most lifecycle tests call the view
functions directly rather than reading every state through the transports.
`openapi.json` has empty schemas for some operations; the helper refuses to call these validated.
The pinned core commit is an integration of the as-yet-unmerged core PRs
BeeverForge/beeverforge-oss#756, #758 and #759, not a commit on core `main`. It describes temporal
action responses, the common catalogue action envelope and preview reads, checked through the
simulator's HTTP routes. The contents of each catalogue action's `data` and other action responses
still lack detailed schemas. A schema also permits additional properties and cannot prove that the
simulator behaves like the core.

The remaining work must exercise the actual transports and every simulator response and stream
frame, account explicitly for operations that the pinned contract does not model, and cover
contract updates without hiding those gaps. The simulator is removed later in #21.

The earlier pinned core described `reply.options` as an array even though it sent a confirmation
object. Core PR BeeverForge/beeverforge-oss#622 corrected the schema; the simulator sends the
complete confirmation, including `typed`, and the product socket test validates it.
The core's `product_answer` accepts `approve` or `reject`, and requires explicit `yes` consent.
The simulator now follows those rules instead of accepting `yes`/`no` as answers, so a test
cannot succeed on a request the core would reject.

## Outcomes and the pinned core

These references identify the core code behind the simulated states, not proof that the simulator
matches all its behaviour. They refer to the commit currently in `contract/core-ref`; recheck
them when updating that file.

| Simulator outcome | Core at `contract/core-ref` |
|---|---|
| `decision` | `beeverforge/runtime/temporal/workflow.py` (the workflow's parked action); `beeverforge/api/app.py` (`/api/v1/inbox`) |
| `merge_human`, `merge_rejected`, `repair_then_merge` | `beeverforge/runtime/temporal/view.py` (merge wait and review); `beeverforge/api/app.py` (inbox merge options) |
| `merge_auto` | `beeverforge/runtime/temporal/view.py` (automatic merge wait) |
| `rate_limit` | `beeverforge/runtime/temporal/workflow.py` (rate-limit parking); `beeverforge/runtime/temporal/view.py` (parked action) |
| `fail_hold` | `beeverforge/runtime/temporal/workflow.py` (held and refinement outcomes); `beeverforge/runtime/temporal/view.py` (parked action) |
| `prod_approval` | `beeverforge/runtime/temporal/view.py` (production gate); `beeverforge/api/app.py` (inbox approval) |
| `wedged` | `beeverforge/runtime/temporal/view.py` (`is_wedged`); `beeverforge/api/app.py` (inbox stop) |
