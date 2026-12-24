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

Linux only (on Windows, inside WSL). `up` takes about a minute: the core at `contract/core-ref`
with its `runtime` extra in a venv of its own, the Temporal CLI at a pinned version with its
checksum checked, the add-on below, two projects on throwaway repositories with
`merge_policy: human`, `beeverforge box prove`, then `beeverforge up`. It starts from an empty environment and refuses to
start when the caller's holds a `BEEVERFORGE_*`, `TEMPORAL_*`, `GH_*`, `GITHUB_*`, model-provider or
cloud-credential variable; see the head of `scripts/stage.bash`.

## The scripted harness

`harness-scripted/` is a plugin on the core's public `harness` axis (the entry point
`harness.scripted`, and a `scripted` binary because `doctor` and `box prove` look for one). It
answers what the core asks of a harness with fixed, valid answers: the sizer's verdict, the
reviewer's verdict, and a commit of one file.

**A card chooses its outcome in its own text**, with a line `scripted-outcome: <name>` (no line is
`delivers`). The core hands every pass the card's text, so nothing is shared between cards, and two
cards with different outcomes never race. A name nobody defined fails the pass and says which names
exist.

| Outcome | What happens | Where the job stops |
|---|---|---|
| `delivers` | sized as fit, one file written, the review approves | the merge gate (`awaiting_your_merge`) |
| `decides` | the first run stops with a question and two options; the tech lead's take is attached by the core's own route | parked (`blocked`, need `decision`); the answer's run delivers |
| `pauses` | the first run reports a usage limit (`pause_reason="rate_limit"`) that lifts in an hour | `paused`; a person's Retry now starts a run that delivers |
| `holds` | the first run and the core's recovery passes stop without finishing, with no question | `on_hold`; Retry from the top starts a run that delivers, Skip ends the job |
| `hangs` | the pass does not end: it waits in a process of the box | `running`, called stuck after 36 seconds (`BEEVERFORGE_STUCK_AFTER_HOURS`); Stop ends it |

## The two projects

`stage` ends a job at `merged`. `release` declares a production in its manifest and nothing before it,
so a job there waits after the merge (`awaiting_prod_approval`) until a person approves the release:
`operator` with the password `test-password`, in the stage's own approver store. The release tags the
throwaway repository and checks the stage's own API as the production's health.

`pauses` and `holds` act differently on the second run, so they count a card's runs in a file named by
the card under the worker's own HOME (the stage's). `STAGE_CORE_REF=<commit>` tries the stage against
another commit of the core than `contract/core-ref`.

One lane holds one card at the gate, so a spec settles its card (merge or discard) before the next
spec's card can start: the `stage` fixture in `e2e/stage/stage.ts` settles every card a spec filed
when the spec ends, whatever its verdict.
