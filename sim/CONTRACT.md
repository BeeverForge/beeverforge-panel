# Simulator contract checks

`npm test`, already run by CI, validates the simulator against the schemas in `contract/`. A
changed schema is read from `contract/` on the next run; there is no copied model in the tests.

- **Views.** `sim/contract.test.ts` and `sim/lifecycle.contract.test.ts` drive the actual
  `Factory` through each scripted outcome, without an engine or network. They check the engine,
  floor, inbox, decisions, journal and job-detail views at each step, and again after decisions,
  retries, skips, merge-gate answers, production approval and stopping a wedged job.
- **Transports.** `sim/server.contract.test.ts` starts the actual simulator against a private,
  in-process rig double. It validates an actual response from every HTTP route the simulator
  answers itself, and each deprecated read alias. Successes and the refusals the core gives are
  both sent: a decision, a merge-gate answer, a production approval, a confirmation's answer, a
  tech-lead suggestion, a scan and each preview verb. Each catalogue row `/api/act/{name}` answers
  without the rig is sent too. Both SSE streams and the floor socket's frames are validated as
  events. The product socket has its own live conversation test.
- **Inventory.** The routes, the versioned reads and the catalogue rows are read from
  `sim/server.ts`'s source (the product rows from `PRODUCT_ACTIONS`). The last transport test
  fails on any of them that no test validated. `POST /api/projects/{project}/enabled` is the one
  route the simulator forwards to the rig unchanged, so its answer is the core's own.

The event schema describes a future envelope. The pinned core's
[`docs/reference/the-front-end-api.md`](https://github.com/BeeverForge/beeverforge-oss/blob/00be02a92f2bf42ec906883ae0070de6b88c2073/docs/reference/the-front-end-api.md#4-streams)
explains how to map today's wire frames into it. The test uses that mapping only for validation;
it does not change what the simulator sends.

## What the contract does not prove

Since core PRs BeeverForge/beeverforge-oss#756, #758, #759 and #765, the pinned contract describes
every write route the simulator answers: the temporal actions, the catalogue envelope, the
production approval, the scan, a confirmation's answer, a suggestion and the preview verbs. Some
responses are still described loosely, and the tests say so rather than call them validated:

- an SSE route's HTTP response has an empty schema; its frames are held to `events.schema.json`
  instead, and `Contract.response` refuses an empty schema;
- the cockpit (`GET /api/factory/{project}`) and each catalogue row's `data` are open objects;
- a schema permits additional properties, and cannot prove the simulator behaves like the core.

Most lifecycle tests call the view functions directly rather than reading every state through the
transports. The simulator is removed later in #21.

## Where the simulator follows the core's semantics

A schema checks a shape; these rules keep a test from passing on a request the core would refuse.

- The tech-lead's pending questions are only yes/no confirmations, as the core's panel channel
  posts with `ask_to_confirm`. Answering one records `approve` or `reject` and resumes nothing.
  A decision is answered from the inbox, through `/api/temporal/act`.
- Each job row carries `need` and `options` as `view._enriched` does: what the inbox says of the
  job, by `floor.ladder.need_kind` and `answers_offered`, and `null` where nobody is asked.
  `contract.test.ts` holds them, each row's state and the merge gate's labels to
  `contract/vocabulary.json`. `/api/v1/vocabulary` itself is the rig's: the simulator passes it
  through.
- A refusal the route raises itself is `{detail}`. An action's refusal is its envelope, with the
  sentence also in `detail`: `/api/act`, the suggestion's staged action and the preview verbs.
- A production approval checks the approver before the gate, as `approve_prod` does. A missing
  field is FastAPI's 422, an empty password a 403, an unknown project a 404, and an approval that
  is not parked a 409. A scan of an unknown project is a 404.
- The core's `product_answer` accepts `approve` or `reject`, and requires explicit `yes` consent.
  The simulator follows those rules instead of accepting `yes`/`no` as answers.
- The product socket sends the complete confirmation in `reply.options`, including `typed`. An
  earlier pinned core described it as an array; core PR BeeverForge/beeverforge-oss#622 corrected
  the schema.

## Outcomes and the pinned core

These references identify the core code behind the simulated states, not proof that the simulator
matches all its behaviour. They refer to the commit currently in `contract/core-ref`; recheck
them when updating that file.

| Simulator outcome | Core at `contract/core-ref` |
|---|---|
| `decision` | `beeverforge/runtime/temporal/workflow.py` (the workflow's parked action); `beeverforge/api/app.py` (`/api/v1/inbox`) |
| `merge_human`, `merge_rejected`, `merge_comments`, `repair_then_merge` | `beeverforge/runtime/temporal/view.py` (merge wait, review, and `can_address`); `beeverforge/floor/ladder.py` (`answers_offered`: the merge options) |
| `merge_auto` | `beeverforge/runtime/temporal/view.py` (automatic merge wait) |
| `rate_limit` | `beeverforge/runtime/temporal/workflow.py` (rate-limit parking); `beeverforge/runtime/temporal/view.py` (parked action) |
| `fail_hold` | `beeverforge/runtime/temporal/workflow.py` (held and refinement outcomes); `beeverforge/runtime/temporal/view.py` (parked action) |
| `prod_approval` | `beeverforge/runtime/temporal/view.py` (production gate); `beeverforge/api/app.py` (inbox approval) |
| `wedged` | `beeverforge/runtime/temporal/view.py` (`is_wedged`); `beeverforge/floor/ladder.py` (`answers_offered`: stop) |
