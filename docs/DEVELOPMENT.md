# Developing the panel

How to run the panel on your machine, what it runs against, and what CI checks. The rules for a
pull request are in [CONTRIBUTING.md](../CONTRIBUTING.md); how the panel works inside is in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

Node 24 LTS (`.nvmrc` names it, and npm refuses another major), npm 11.17 or later, and Python 3.12
or later for the rig. The rig's API runs in WSL on Windows, or directly on Linux and macOS (its
registry takes a POSIX file lock). [CONTRIBUTING.md](../CONTRIBUTING.md) has the checks to run before a
pull request.

```bash
npm run setup           # npm ci, then only the reviewed install scripts
npm run rig:install     # once: a venv with the core at contract/core-ref, for the rig
npm run rig:serve       # terminal 1 — the API on :8788, with a registry of its own
npm run rig:seed        # once — 4 synthetic projects, 24 cards, 11 requirements
npm start               # terminal 2 — the factory simulator on :8790 and the panel on :5173
```

Open <http://127.0.0.1:5173/>. The dev server listens on `127.0.0.1` on every machine, the address
`npm run e2e`, `scripts/compare.mjs` and `scripts/demo.mjs` ask by default: Vite's own default,
`localhost`, is `::1` alone on Windows 11 with Node 24, where `127.0.0.1:5173` was refused
([#235](https://github.com/BeeverForge/beeverforge-panel/issues/235)). The core's own page,
`panel.html`, reads the same live floor at <http://127.0.0.1:8790/>, so the two can be compared
side by side.

To try the panel against a change to the core before it is merged, point the rig at a checkout:
`BEEVERFORGE_CORE=../beeverforge-oss npm run rig:install`.

Against a real deployment instead (for example `docker compose up` on :8787):

```bash
npm run dev:live        # the panel on :5173, every /api call to :8787 (.env.live)
PANEL_API=http://127.0.0.1:9000 npm run dev:live   # a deployment on another address
```

The dev server passes `/api`, `/auth`, `/healthz` and `/readyz` to that address, the sockets
included, so the browser talks to one origin as it does through [the image](IMAGE.md).

## The test bed

| piece | what it is | where |
|---|---|---|
| the rig | the core's own API, served with a registry, board, journal, metrics store and `HOME` of its own under `~/.panel-rig`. No worker and no engine run, and the engine address is a closed port, so nothing registered there is ever picked up by a real agent or spends a harness token | `scripts/rig.bash` |
| the seed | writes the synthetic projects and cards through the public API, and commits the synthetic requirements into each product's context repository | `scripts/seed.ts`, `stage/world/` |
| the factory simulator | a reverse proxy in front of the rig that answers, itself, every route only an engine and a worker could answer — the jobs and their streams, their logs, the floor's verdict, what needs a person, the tech lead, spend, the tasks that went badly, previews and the product role's replies — and passes everything else through. It picks cards up from the real TO-DO column and walks each one through the real stations with scripted outcomes | `sim/` |
| the stage | the core's API, a real engine and a real worker whose agent calls no model, with the same synthetic projects and cards on it. It needs none of the pieces above, and nothing on it is simulated | `scripts/stage.bash`, [`stage/`](../stage/README.md) |

Everything in the seed is invented: no customer, no real code.

The browser tests have moved from the simulator to the stage
([#22](https://github.com/BeeverForge/beeverforge-panel/issues/22)). The directory a spec is in says
which suite runs it: the specs of `e2e/stage/` run on the stage, and any other of `e2e/` on the
simulator. None is left there: until that suite is removed, CI's `e2e` and `image` jobs start
everything it needs and run no browser test.

The test bed is tooling for now, as the core's ADR-0059 D8 decided: once every browser test runs
against the real API and a real engine, the rig, its seed and the simulator are removed with `panel.html`
([#21](https://github.com/BeeverForge/beeverforge-panel/issues/21)). Until then they are how the
panel is worked on and tested, and `scripts/compare.mjs`, which needs both pages, goes with them.

The simulator's controls, for a demo or a test:

```bash
SIM_SPEED=3 npm run sim                                    # three times faster
SIM_FORCE="tidepool-mobile=decision,quarry-api=prod_approval" npm run sim
curl -X POST "127.0.0.1:8790/__sim/force?project=atlas-docs&outcome=fail_hold"   # its next card
curl -X POST "127.0.0.1:8790/__sim/stage?project=atlas-docs&outcome=merge_rejected"  # now
curl 127.0.0.1:8790/__sim                                  # what is live right now
```

`force` sets the outcome of the project's next card, so it waits for whatever the line is doing.
`stage` ends what the line is doing and starts a card on the outcome at once, skipping the spec
check; a test that needs one state uses it.

Outcomes: `merge_human`, `merge_rejected` (the merge gate after the review rejected it),
`merge_comments` (the gate offers to address forge comments),
`merge_auto`, `decision`, `repair_then_merge`, `rate_limit`, `fail_hold`, `prod_approval`, `wedged`.
The simulator keeps its runs in memory: restarting it puts the cards it was working on back to
where the board holds them.

`npm run rig:reset` stops the rig and deletes everything it wrote.

## Layout of the source

| path | what |
|---|---|
| `contract/` | the core's API contract at `core-ref` |
| `src/app/` | the shell, the command palette and the addresses: every page of a line is under `/p/<project>/`, and the earlier addresses redirect there |
| `src/api/` | the typed client: `generated/` from `contract/` (`npm run gen:types`), `types.ts` for the fields the server writes into untyped dicts, `words.ts` for the server's words, `queries.ts`, `actions.ts`, `http.ts` |
| `src/live/` | the streams, where a job stands on the line (`pipeline.ts`), one clock for every timer |
| `src/features/floor/` | the cabinet (lines × stations), Needs you, recently finished |
| `src/features/line/` | one line in depth: the live station strip, its log, the tech lead, how it runs, its runs |
| `src/features/board/` | the board, the card drawer, the card form with pickup's live verdict, pull requests, previews |
| `src/features/logs/`, `costs/`, `product/` | every run's log; spend, autonomy and the knowledge-map A/B; the product owner's room |
| `src/features/tasks/` | the tasks that went badly in a window and one task's records, reached from the line's costs; offered only where the server answers `/api/v1/tasks/` |
| `src/features/requirements/` | a product's requirements on a page of their own: what is valid today, filtered and counted, their history; one opened to its text, decisions, open questions and cards |
| `src/features/answer/` | every answer a person gives the floor, drawn the same wherever it is asked |
| `src/styles/tokens.css` | the design tokens, both themes |
| `docker/`, `image/` | the panel's image, and the tests that ask a container of it |
| `PRODUCT.md`, `DESIGN.md`, `.impeccable/` | the product record and the design direction this was built to |

## Checks

CI runs installation, typecheck, lint, unit tests, the production build, the dependency policy
(install scripts, advisories and every package's licence) on Linux for each pull request, and
Shellcheck. Windows is switched off in the matrices of `platform` and `e2e`, not removed: their
Windows steps are kept, and adding `windows-latest` back to the list runs them again, with the
browser and the panel native and the core API in WSL.

The browser tests run in three jobs. `e2e` runs the simulator's suite against the production build,
and `image` builds the [image](IMAGE.md), tests a container of it and runs the same suite through it.
`stage` runs the specs of `e2e/stage/` through the image, on the [stage](../stage/README.md). `e2e`
and `image` are cut into four parts that run side by side, each with a simulator of its own, and
`stage` into two, each with a stage of its own; to run one here,
`node scripts/ci-e2e.mjs --shard=1/4` or `node scripts/ci-stage.mjs --shard=1/2` (Linux, or WSL).
The required `check` passes only if `platform`, `e2e`, `image` and `stage` all succeed, in every
part. The initial JavaScript budget includes the entry and all its static imports, separately gzipped: 165 KiB maximum
(147.5 KiB at `bbe5b20`).

```bash
npm run typecheck && npm run lint
npm test                # unit: the stream merge, a job's place on the line, no copied words
npm run e2e             # end to end against the simulator: no spec is left there, so Playwright
                        # answers "No tests found"
npm run e2e:stage       # end to end on the stage: a job from its card to its merge, every answer a
                        # person gives, the floor, the board, phone widths, axe accessibility (Linux,
                        # or WSL; starts the stage)
npm run test:image      # needs Docker: builds the image and asks a container of it
npm run build           # the production bundle in dist/, with its THIRD-PARTY-NOTICES
npm run budget          # check the initial JavaScript after building
npm run names           # no name the core's guards refuse, the built files included, after building
npm run audit:policy    # no high or critical advisory without a reviewed exception
npm run licences        # every package's licence is compatible with Apache-2.0 (scripts/licence-reviews.json)
```

`PANEL_IMAGE=<tag> node scripts/ci-e2e.mjs` runs the simulator's suite through an image, and
`PANEL_IMAGE=<tag> node scripts/ci-stage.mjs` the stage's. `e2e/stage/image.spec.ts`, which holds the
image's Content-Security-Policy in a browser, runs only with it.

## The README's pictures

`scripts/readme-media.mjs` draws every picture of the README from the running panel, in the dark and
the light theme, into `docs/screens/`. Draw them again when a screen they show changes. It needs an
ffmpeg with the libwebp encoder, on the `PATH` or named by `FFMPEG`, and the panel on `:5173`
(`npm run dev`).

Each run starts from a rig just seeded (`npm run rig:reset`, then `rig:serve` and `rig:seed`) and a
simulator just started, because the tour answers one card and merges another:

```bash
# the animation at the top, once for each theme: start the tour as soon as the simulator is up
SIM_SPEED=3 SIM_FORCE="atlas-docs=merge_human,harbour-ledger=decision,quarry-api=repair_then_merge,tidepool-mobile=repair_then_merge" npm run sim
node scripts/readme-media.mjs tour dark       # then, on a new start: tour light

# the stills: wait until harbour-ledger is at its merge gate, about 30 seconds
SIM_SPEED=3 SIM_FORCE="atlas-docs=merge_auto,harbour-ledger=merge_rejected,quarry-api=repair_then_merge,tidepool-mobile=decision" npm run sim
node scripts/readme-media.mjs stills
```

The README's pictures give the card "Search every guide…" of `atlas-docs` a shorter title, edited on
its board before the simulator started: the seed's title is long on purpose, for the browser tests.

## Recording a demo

`scripts/demo.mjs` drives a real browser through a captioned tour (the floor, a decision, a merge,
a line, the board, the product room, costs, ⌘K, the light theme) and saves it to
`docs/demo/panel-demo.webm` (git-ignored). Start the simulator with the outcomes the tour needs
(the command is at the top of the script), then `node scripts/demo.mjs`. About 110 seconds. The
cursor and captions are drawn into the recording only.

The README's video is this recording. GitHub draws a player only for a video attached to an issue or
a pull request, never for a file of the repository, so it is attached to
[#491](https://github.com/BeeverForge/beeverforge-panel/issues/491). To replace it, convert the new one
to H.264 under 10 MB, attach it with `gh issue comment --attach`, and put its address in the README, on
a line of its own. The first second is the page opening, and the first frame is the video's cover:

```bash
ffmpeg -ss 1.2 -i docs/demo/panel-demo.webm -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -movflags +faststart -an docs/demo/tour.mp4
```
