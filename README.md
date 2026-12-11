# BeeverForge Panel

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution guidelines and checks.

The BeeverForge panel, rebuilt in React. It is a client of the core
([BeeverForge/beeverforge-oss](https://github.com/BeeverForge/beeverforge-oss)) and uses its public
front-end API only
([`the-front-end-api.md`](https://github.com/BeeverForge/beeverforge-oss/blob/main/docs/reference/the-front-end-api.md)):
the versioned `/api/v1/` reads, the catalogued actions, the two server-sent-event streams and the
two sockets. The core is headless; this panel replaces the page it still serves today
(`beeverforge/api/panel.html`), as the core's ADR-0059 records
([BeeverForge/beeverforge-oss#590](https://github.com/BeeverForge/beeverforge-oss/pull/590)).

**Released, not yet started by the core.** The panel reaches a deployment as an
[image of its own](#the-image), serving the built files and passing everything else to the core on
the same origin. A [release](docs/RELEASING.md) publishes it, and `main` is released every night
once anything merged: the first was
[`v0.1.0`](https://github.com/BeeverForge/beeverforge-panel/releases/tag/v0.1.0), and the newest is
[Latest](https://github.com/BeeverForge/beeverforge-panel/releases/latest), whose page names its
image by digest. The core's compose file does not start it yet
([#9](https://github.com/BeeverForge/beeverforge-panel/issues/9)), so a deployment still serves the
core's `panel.html` until the switch
([#20](https://github.com/BeeverForge/beeverforge-panel/issues/20)). The work is tracked in
[epic #2](https://github.com/BeeverForge/beeverforge-panel/issues/2), and each issue's priority
label says how soon ([CONTRIBUTING.md](CONTRIBUTING.md#issues-and-their-priority)).

What it is for: the operator who keeps the floor open all day. Every production line is on one
screen, each live card sits at the station it has reached and moves when the server says it moved,
and what needs a person is answered on the card itself. See [COMPARISON.md](COMPARISON.md) for the
side-by-side with the default panel, measured on the same live floor.

## Run it

Node 24 LTS, npm 11.17 or later, and Python 3.12 or later for the rig. The rig's API runs in WSL
on Windows, or directly on Linux and macOS (its registry takes a POSIX file lock).

```bash
npm run setup           # npm ci, then only the reviewed install scripts
npm run rig:install     # once: a venv with the core at contract/core-ref, for the rig
npm run rig:serve       # terminal 1 — the API on :8788, with a registry of its own
npm run rig:seed        # once — 4 synthetic projects, 25 cards, 7 requirements
npm start               # terminal 2 — the factory simulator on :8790 and the panel on :5173
```

Open <http://127.0.0.1:5173/>. The default panel reads the same live floor at
<http://127.0.0.1:8790/>, so the two can be compared side by side.

To try the panel against a change to the core before it is merged, point the rig at a checkout:
`BEEVERFORGE_CORE=../beeverforge-oss npm run rig:install`.

Against a real deployment instead (for example `docker compose up` on :8787):

```bash
npm run dev:live        # the panel on :5173, every /api call to :8787 (.env.live)
```

## The image

How the panel reaches a deployment (the core's ADR-0059 D4): nginx serving the built files, in
front of the core on the same origin, so the credential cookie and both sockets work as they do on
the core's own page. Node builds it; the image that runs has none.

```bash
npm run image            # docker build -f docker/Dockerfile -t beeverforge-panel .
docker run --network <the core's> -p 127.0.0.1:8787:8080 beeverforge-panel
```

| setting | what it is | default |
|---|---|---|
| `BEEVERFORGE_CORE_URL` | where the core is: `http://<host>[:<port>]`, a name the container's DNS answers with an IPv4 address (a compose service), or an address | `http://panel:8787`, the core's compose service |
| `BEEVERFORGE_PREVIEW_DOMAIN` | the core's own setting, and it must be the same value: every request under it goes to the core whole. Empty turns that off | `preview.localhost` |

A setting it cannot read stops the container with a sentence naming it.

| request | answered by |
|---|---|
| any host under the preview domain, every path | the core, whose answer comes back as it was |
| `/`, `/board`, `/costs`, `/logs…`, `/product…`, `/p/{project}` and its `board`, `logs`, `costs`, `product`, `card`, `pr` and `preview` paths | the image: the page, never stored |
| `/assets/*` | the image, kept for a year |
| `/layer-order.css`, `/theme.js`, `/favicon.svg` | the image, asked about every time |
| everything else (the API, the streams, the sockets, the sign-in) | the core, with the path, the `Host` and the `X-Forwarded-Proto` as they arrived |

Nothing on the deployment's host may be framed. The page's policy is `default-src 'self'` and allows
no inline script or style, except the `<style>` elements two of the panel's libraries write, let in
by a nonce minted for each response. No request leaves the deployment. An image named in a card, a
pull request or an agent's message is never drawn: it is a link to follow, or text. The image's log leaves out every query string, where a
socket's credential travels. TLS is the deployment's to put in front, as it is for the core: the
image passes on the `X-Forwarded-Proto` it receives and sets none.

A new page route needs its address in `docker/panel.conf.template`; `npm run test:image` asks the
image for every route the router has.

## The contract

`contract/` holds the core's `openapi.json`, `events.schema.json` and `vocabulary.json` at one
commit of the core, named in `contract/core-ref`; the types in `src/api/generated/` are generated
from the first two, and the rig installs the core at the same commit.
[contract/README.md](contract/README.md) says how to move to a newer core.
`scripts/contract-routes.test.ts` fails when `src/` calls an address under `/api/` that the contract
does not list.

## The server's words

The line's stations, what each state means, why a job needs a person and with what it is answered,
what a board column is for, how a run ended and the panel's name are the server's. The panel reads
them from `/api/v1/vocabulary` when it opens and keeps no copy, so against a core that does not
serve that route it says the server needs upgrading and draws nothing else. A read with no answer in
8 s is given up and asked again. A deployment sets the name with `BEEVERFORGE_PLATFORM_NAME`. `scripts/server-words.test.ts` fails when `src/` spells two
keys of one of the core's lists together, a published sentence, or the default name.

## Names the core refuses

The core's guards that read `panel.html` refuse names in it: a vendor in a heading, a chat vendor
anywhere, an OpenFactory 0.7 name, the platform's former name, a route that names a vendor.
`scripts/names.ts` holds this repository to the same rules, read from those guards as
`contract/core-ref` has them, so a name the core adds is refused here from the next contract pull.
It reads the source, the simulator and scripts, the documents, the image's files, the workflows and
the built files, and leaves out tests, comments and `node_modules`. `ALLOWED` in that file lists
the few names said on purpose, each with its reason.

The panel speaks English, whoever reads it. `scripts/one-language.ts` refuses, in the text of the
panel's screens, the Portuguese words the core's guard refuses in `panel.html`, read from that guard.

## The test bed

| piece | what it is | where |
|---|---|---|
| the rig | the core's own API, served with a registry, board, journal, metrics store and `HOME` of its own under `~/.panel-rig`. No worker and no engine run, and the engine address is a closed port, so nothing registered there is ever picked up by a real agent or spends a harness token | `scripts/rig.bash` |
| the seed | writes the synthetic projects and cards through the public API, and commits the synthetic requirements into each product's context repository | `scripts/seed.ts`, `sim/fixtures.ts`, `sim/requirements/` |
| the factory simulator | a reverse proxy in front of the rig that answers, itself, every route only an engine and a worker could answer — the jobs and their streams, their logs, the floor's verdict, what needs a person, the tech lead, spend, previews and the product role's replies — and passes everything else through. It picks cards up from the real TO-DO column and walks each one through the real stations with scripted outcomes | `sim/` |

Everything in the seed is invented: no customer, no real code.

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

## How it stays live

```
/api/temporal/stream (SSE) ─┐  every frame → the engine query's cache entry,
                            │  then the reads the server derives from the jobs (the floor's
                            │  sentence, what needs you, boards, the run's details) are asked once
                            │  per burst — not on a timer
/api/stream (WebSocket) ────┤  projects and the tech lead's conversation, pushed per project
/api/jobs/…/stream (SSE) ───┤  a run's log, shared by every view that shows it; resumes with
                            │  Last-Event-ID; at most four at once, past that read on change
/api/product/stream (WS) ───┘  the product conversation, one socket per conversation on screen
```

Polling only runs while a stream is down (20 s for the jobs and the floor, 15 s for what needs
you, 30 s for the tech lead's narration). While the streams are up, a quiet floor makes no
requests at all. What this browser asked of a job shows on its card at once and clears the moment
the engine's next frame for that job lands.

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
| `src/features/answer/` | every answer a person gives the floor, drawn the same wherever it is asked |
| `src/styles/tokens.css` | the design tokens, both themes |
| `docker/`, `image/` | the panel's image, and the tests that ask a container of it |
| `PRODUCT.md`, `DESIGN.md`, `.impeccable/` | the product record and the design direction this was built to |

## Checks

CI runs installation, typecheck, lint, unit tests, the production build, the dependency policy and
the Playwright suite on both Linux and Windows for each pull request. On Windows, the browser and
panel run natively and the core API runs in WSL. Shellcheck runs on Linux. On Linux it also builds
the [image](#the-image), tests a container of it and runs the Playwright suite through it. The
required `check` passes only if both platforms, both browser runs and the image succeed. The initial
JavaScript budget includes the entry and all its static imports, separately gzipped: 165 KiB maximum
(about 160 KiB today).

```bash
npm run typecheck && npm run lint
npm test                # unit: the stream merge, a job's place on the line, no copied words
npm run e2e             # end to end against the simulator: the live floor, answering, the board,
                        # the product room, axe accessibility, phone widths (needs `npm start`)
npm run test:image      # needs Docker: builds the image and asks a container of it
npm run build           # the production bundle in dist/
npm run budget          # check the initial JavaScript after building
npm run names           # no name the core's guards refuse, the built files included, after building
```

`PANEL_IMAGE=<tag> node scripts/ci-e2e.mjs` runs the whole browser suite through an image, with the
simulator as its core.

## Recording a demo

`scripts/demo.mjs` drives a real browser through a captioned tour (the floor, a decision, a merge,
a line, the board, the product room, costs, ⌘K, the light theme) and saves it to
`docs/demo/panel-demo.webm` (git-ignored). Start the simulator with the outcomes the tour needs
(the command is at the top of the script), then `node scripts/demo.mjs`. About 100 seconds. The
cursor and captions are drawn into the recording only.

## Known gaps

- **Not at parity.** [docs/PARITY.md](docs/PARITY.md) lists what the default panel does and this one
  does not yet, with the issue for each.
- **Not started by the core.** The image is released
  ([Latest](https://github.com/BeeverForge/beeverforge-panel/releases/latest)), and the core's
  compose file does not start it yet ([#9](https://github.com/BeeverForge/beeverforge-panel/issues/9)),
  so a deployment still serves `panel.html` until the switch
  ([#20](https://github.com/BeeverForge/beeverforge-panel/issues/20)).
- **The image has only met the simulator** and a stand-in for the core, not a real deployment.
- **The product role's replies are the simulator's**, a few fixed patterns; a real deployment's
  come from its worker. Requirements, documents, the system map and the agenda are the rig's own.
- **A board read by a product-only credential** opens the product room rather than a read-only
  board.

## Licence

Apache-2.0, like the core: see [LICENSE](LICENSE) and [NOTICE](NOTICE).
