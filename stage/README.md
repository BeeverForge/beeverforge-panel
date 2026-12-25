# The stage

A real core API, a real engine and a real worker on one machine, whose coding agent calls no model.
The browser suite's tests put cards on it through `/api/act/*`, as the panel's own buttons do, and
the panel shows what the core says (BeeverForge/beeverforge-panel#22). It is test tooling: nothing
here is in the panel's image, and the panel gains no runtime dependency from it.

```bash
bash scripts/stage.bash up      # prints STAGE_API=http://127.0.0.1:18787
bash scripts/stage.bash down    # stops everything it started, deletes what it wrote
npm run e2e:stage               # up, the panel in front of it, the specs of e2e/stage/, down
```

Linux only (on Windows, inside WSL). `up` takes two to three minutes: the core at `contract/core-ref`
with its `runtime` extra in a venv of its own, the Temporal CLI at a pinned version with its
checksum checked, the add-on below, six projects on throwaway repositories with
`merge_policy: human`, `beeverforge box prove` for each, then `beeverforge up` and the cards of the
synthetic world. It starts from an empty environment and refuses to
start when the caller's holds a `BEEVERFORGE_*`, `TEMPORAL_*`, `GH_*`, `GITHUB_*`, model-provider or
cloud-credential variable; see the head of `scripts/stage.bash`.

To run some specs while you write them, keep a stage up, serve the panel in front of it and name them:

```bash
PANEL_API=http://127.0.0.1:18787 npx vite preview --host 127.0.0.1 --port 14173    # after npm run build
PANEL_URL=http://127.0.0.1:14173 npx playwright test --config playwright.stage.config.ts board answers
```

## The six projects

**`stage` and `release` are empty, and pickup is on.** `stage` ends a job at `merged`. `release`
declares a production in its manifest and nothing before it, so a job there waits after the merge
(`awaiting_prod_approval`) until a person approves the release: `operator` with the password
`test-password`, in the stage's own approver store. The release tags the throwaway repository and
checks the stage's own API as the production's health.

**`harbour-ledger`, `tidepool-mobile`, `quarry-api` and `atlas-docs` are the synthetic world**
(`world/`), and pickup is off. `world/world.json` holds their cards and `world/requirements/` the
requirements of the first two; `world/seed.py` writes the cards through the public API. Everything in
it is invented: no customer, no real code. The rig's seed and the simulator read the same files.

- **A card of Done was delivered.** Nobody may move a card to Done, so its job ran, stopped at the
  merge gate and was merged. The card has a run, a journal and a pull request to show for it.
- **A card of TO-DO is not picked up behind a spec's back.** With pickup on, the worker would take it at
  the poller's next tick, up to three minutes later and in the middle of whichever spec was
  running. A page of these lines says that their pickup is off, because it is.
- **A spec that needs a run on one of them starts its own card by name** (`/api/act/start`), which
  needs no pickup. `stage()` below does it.

## The scripted harness

`harness-scripted/` is a plugin on the core's public `harness` axis (the entry point
`harness.scripted`, and a `scripted` binary because `doctor` and `box prove` look for one). It
answers what the core asks of a harness with fixed, valid answers: the sizer's verdict, a change with
a test of it, the reviewer's verdict, and the product role's reply.

**A card chooses its outcome in its own text**, with a line `scripted-outcome: <name>` (no line is
`delivers`). The core hands every pass the card's text, so nothing is shared between cards, and two
cards with different outcomes never race. A name nobody defined fails the pass and says which names
exist.

| Outcome | What happens | Where the job stops |
|---|---|---|
| `delivers` | sized as fit, a file and its test written, the review approves | the merge gate (`awaiting_your_merge`) |
| `flags` | as `delivers`, and the review approves with findings | the merge gate, "Review approved it, with flags" |
| `rejects` | as `delivers`, and the review rejects it over a point only a person can decide | the merge gate, "Review rejected it" |
| `decides` | the first run stops with a question and two options; the tech lead's take is attached by the core's own route | parked (`blocked`, need `decision`); the answer's run delivers |
| `pauses` | the first run reports a usage limit (`pause_reason="rate_limit"`) that lifts in an hour | `paused`; a person's Retry now starts a run that delivers |
| `holds` | the first run and the core's recovery passes stop without finishing, with no question | `on_hold`; Retry from the top starts a run that delivers, Skip ends the job |
| `fails` | the first run's change does not pass the project's check, and no repair mends it | `on_hold` with the check's output; Retry from the top starts a run that delivers |
| `refines` | the run changes nothing and says which material the card lacks | the job ends at `needs_refinement` |
| `hangs` | the pass does not end: it waits in a process of the box | `running`, called stuck after 36 seconds (`BEEVERFORGE_STUCK_AFTER_HOURS`); Stop ends it |

**A message to the product role chooses its answer the same way**, with the same line in the message:

| Answer | What the role says |
|---|---|
| `answers` (no line) | one sentence that quotes the message |
| `streams` | seventeen sentences, one each half second, after a look at the board: what is on the page while an answer is written |
| `proposes` | a requirement, kept by the core until a person says yes |

**So does a question to a line's tech lead** ("Ask the tech lead", the row `ask`). A line of its own cannot
be typed in the page's box, so a spec asks these through the row:

| Answer | What the tech lead says |
|---|---|
| (no line) | one sentence, the same for every question |
| `suggests` | proposes to resume the card the question names (`#12`): the proposal with its button |
| `notifies` | tells the operators what the question says: a question of the factory's, with two answers |

`pauses`, `holds` and `fails` act differently on the second run, so they count a card's runs in a file named
by the project and the card under the worker's own HOME (the stage's). `STAGE_CORE_REF=<commit>` tries
the stage against another commit of the core than `contract/core-ref`.

An outcome is a row of `OUTCOMES` (`beeverforge_scripted/__init__.py`) or of `TALKS` or `ASKED` (`talk.py`), with a
unit test in `tests/` (`bash scripts/stage.bash unit`) and a test against the real core in
`e2e/stage/`: the core may read an answer differently from what its shape suggests.

## Writing a spec

```ts
import { askOf, answered, test } from "./stage";

test("…", async ({ page, stage }) => {
  const card = await stage({ project: "quarry-api", title: `… ${Date.now()}`, outcome: "flags" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
```

`stage` files the card, has the worker take it, and settles it when the spec ends, whatever its
verdict: the job is discarded, released, stopped or skipped, and the card is closed, so the line is
as the seed left it. It has to be: a line has one lane, and a card left at a gate would keep the
next spec's card from starting. A card that was merged stays in Done.

Tests that only read one card share it: `stagedForAll(card, state)`, called in their `describe`, stages it
before the first of them, waits for the state and settles it after the last. `filedBy: "product role"`
opens the card as the product role does for a person who asked, which the core requires before the
product room may narrow what a stopped card must meet.

`e2e/stage/stage.ts` also has `act` (a row of the catalogue), `inboxItem` (what the server says it
needs from a person), `journal` (what the run wrote), `askOf` (the card's ask on the page) and
`answered` (press an answer; returns what was sent and what the core said).

## Moving a spec here

1. `git mv e2e/<name>.spec.ts e2e/stage/`, and make its imports `../test`, `../a11y`, `../board-routes`,
   `../conversation`. The directory decides which suite runs it, so it leaves the simulator's at once.
2. If it only reads pages or answers its own routes, run it: the projects and cards it names are here.
3. If it drove the simulator (`e2e/sim.ts`), take `test` from `./stage` and stage a card:

   | The simulator's | Here |
   |---|---|
   | `merge_human`, `merge_auto`, `repair_then_merge` | `delivers` (a merge is always a person's) |
   | `merge_rejected` | `rejects`, or `flags` |
   | `decision` | `decides`, and the state is `blocked` |
   | `rate_limit` | `pauses` |
   | `fail_hold` | `fails` (a red check) or `holds` (the agent stopped) |
   | `prod_approval` | `delivers` on `release`, then merge it |
   | `wedged` | `hangs`, after 36 seconds |
   | a parked card (`simPark`) | `holds`, with `filedBy: "product role"` |

4. Ask about the card the spec staged, by its number. Read the words a page should show from the
   server and do not restate them: the simulator's sentences are not the core's.
5. Run it three times in a row on one stage. A second run finds what the first one left behind.
6. Change its path in `docs/PARITY.md`.

## What the stage cannot reach

A spec that needs one of these answers that one read or write itself (`page.route`), on top of what
the core sends, and says so.

- **Review comments on the forge** (the gate's "Address comments"): the local forge keeps none.
- **A yes to a proposed requirement**: the core writes one only for a person it can name as an
  approver of the product, and the stage's panel is open, so whoever asks is nobody. Nor does it offer
  that nobody the two buttons of a proposal (`aProposal` in `e2e/conversation.ts` holds both).
- **A line of the product conversation that is "mine" once it is read again**: for the same reason the
  core hands every line back as nobody's.
- **A preview**: one runs in Docker, and this deployment names no runtime for them.
- **A comment with a person's name on it**: the panel is open, so the core has no name to write.
- **Anything old**: a card delivered before the board's two-week window, a cost of last month. The
  stage is minutes old and the core dates its own records.
- **Money**: no model is called, so every run costs $0.00.
- **A core that fails to answer**, an engine that is down, two halves on different builds: the stage is
  one healthy deployment that every spec shares.
