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

**Released, and a deployment turns it on.** The panel reaches a deployment as an
[image of its own](#the-image), serving the built files and passing everything else to the core on
the same origin. A [release](docs/RELEASING.md) publishes it, and `main` is released every night
once anything merged: the first was
[`v0.1.0`](https://github.com/BeeverForge/beeverforge-panel/releases/tag/v0.1.0), and the newest is
[Latest](https://github.com/BeeverForge/beeverforge-panel/releases/latest), whose page names its
image by digest. The core's compose file names one release of it, pinned by digest, as the service
`panel` ([#9](https://github.com/BeeverForge/beeverforge-panel/issues/9)). It is off until three
rows of the deployment's `.env.compose` turn it on, and the core's `docker-compose.yml` and
`.env.compose.example` say which. A deployment that writes none of them still serves the core's
`panel.html` until the switch ([#20](https://github.com/BeeverForge/beeverforge-panel/issues/20)).
The work is tracked in
[epic #2](https://github.com/BeeverForge/beeverforge-panel/issues/2), and each issue's priority
label says how soon ([CONTRIBUTING.md](CONTRIBUTING.md#issues-and-their-priority)).

What it is for: the operator who keeps the floor open all day. Every production line is on one
screen, each live card sits at the station it has reached and moves when the server says it moved,
and what needs a person is answered on the card itself. Nothing opens by itself: the oldest ask is
the screen's one red plate, with its answers, and every other ask is flagged on its card and listed
in Needs you with the same answers. The floor says how current it is where it is drawn: "Last
change 12 s ago" while the streams are live, "Not live — last read 1 min ago" when they are down.

| the floor | one line | a phone, 390 px |
|---|---|---|
| ![The floor: every production line with its live card and the station it has reached, the oldest ask a red plate with its answers, and Needs you beside them](docs/screens/floor.png) | ![One line's page: its stations with the time each took, the merge gate with the review's findings, its live log, the tech lead and how the line runs](docs/screens/line.png) | ![The floor on a phone: what needs you first, then the lines](docs/screens/phone.png) |

[Beside the core's page](#beside-the-cores-page) measures it against `panel.html` on the same live
floor, and [docs/PARITY.md](docs/PARITY.md) lists everything that page does and where this one
does it, and why where it does it differently.

## Run it

Node 24 LTS (`.nvmrc` names it, and npm refuses another major), npm 11.17 or later, and Python 3.12
or later for the rig. The rig's API runs in WSL on Windows, or directly on Linux and macOS (its
registry takes a POSIX file lock). [CONTRIBUTING.md](CONTRIBUTING.md) has the checks to run before a
pull request.

```bash
npm run setup           # npm ci, then only the reviewed install scripts
npm run rig:install     # once: a venv with the core at contract/core-ref, for the rig
npm run rig:serve       # terminal 1 — the API on :8788, with a registry of its own
npm run rig:seed        # once — 4 synthetic projects, 25 cards, 7 requirements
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
included, so the browser talks to one origin as it does through [the image](#the-image).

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
| `BEEVERFORGE_CORE_URL` | where the core is: `http://<host>[:<port>]`, a name the container's DNS answers with an IPv4 address (a compose service), or an address | `http://core:8787`, the core's compose service |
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
pull request or an agent's message is never drawn: it is a link to follow, or text. TLS is the
deployment's to put in front, as it is for the core: the image passes on the `X-Forwarded-Proto` it
receives and sets none.

The image's log leaves out every query string, because the core reads a credential from `?token=`
on any request. nginx quotes a request whole in an error line, so the image writes none below
`crit` (nginx logs a few request failures at `crit` itself, a full disk among them, and those can
still quote one). A request the core did not answer is in the access log instead, with the core's
address that was tried (`core=`, `-` when the name did not resolve) and what came back
(`core_status=`).

A new page route needs its address in `docker/panel.conf.template`; `npm run test:image` asks the
image for every route the router has.

The image carries the panel's `LICENSE` and `NOTICE` in `/usr/share/doc/beeverforge-panel/`, and
beside them `THIRD-PARTY-NOTICES`: every package whose code or files are in the build, the Archivo
font's among them, with the licence it states and the text of each licence and notice file it
ships. The build writes it from what it bundles (`scripts/notices.ts`), so a new dependency's notice
is there from its first build; `npm run test:image` holds it to the source maps of the bundle the
image serves.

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

The test bed is tooling for now, as the core's ADR-0059 D8 decided: once the browser tests run
against the real API and a real engine in CI ([#22](https://github.com/BeeverForge/beeverforge-panel/issues/22)),
the rig, the seed and the simulator are removed with `panel.html`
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

Polling only runs while a stream is down: 20 s for the jobs and the floor, 15 s for what needs
you and 60 s for the trackers' budget while the engine stream is down, 30 s for the projects and
15 s for a line's messages while the floor socket is. Two reads run on a timer whatever the streams
do: the tech lead's narration, which has no stream of its own, once a minute, and every 30 s while the engine
stream is down (on no clock in the product room, so while that stream is down the room reads none until it is
back), and the jobs, once the engine stream has been silent for 60 s, to check that it missed nothing. A
deployment's engine stream is not silent at rest: every 10 s it sends a frame in which only the poller's
clocks moved. In place of the jobs' check, such a frame asks one read a minute, the oldest of the floor's
sentence, what needs you and the trackers' budget, so each is at most about three and a half minutes old. Either way a quiet
floor asks twice a minute, held against a real core by `e2e/stage/at-rest.spec.ts`. While the engine stream is up, the
trackers' budget is asked again with a burst's reads, and only once its last answer is a minute
old, as long as the server keeps it. What this browser asked of a job shows on its card at once
and clears the moment the engine's next frame for that job lands.

## Beside the core's page

Until the core's `panel.html` is retired ([#21](https://github.com/BeeverForge/beeverforge-panel/issues/21)),
the test bed serves both on one live floor: the core's page through the simulator at
<http://127.0.0.1:8790/>, as the rig's core (`contract/core-ref`) serves it, and this panel at
<http://127.0.0.1:5173/>. With `npm start` running, `node scripts/compare.mjs` watches each page
for 60 s after it settles, the floor and then a line's page, and reports the API requests it made
and axe's serious and critical findings.

Measured on 11 December 2026, this panel at `bbe5b20` and the core's page at `a855d238`, in two
runs: a quiet floor (three lines waiting on a person, the fourth with nothing to pick up), and a
working one (two lines moving through their stations, the other two waiting):

| | the core's page | this panel |
|---|---|---|
| API requests in a minute, quiet floor | **51**: `/api/floor` 33, the narration 10, what needs you 4, jobs 3, budget 1 | **3**: the narration 2, jobs 1 |
| … a line's page, quiet floor | **22**: the narration 10, what needs you 4, jobs 3, the line's floor 3, its messages 1, budget 1 | **3**: the narration 2, jobs 1 |
| … working floor | **57**: `/api/floor` 39, and the same 18 others | **39**: the floor, what needs you, jobs and the narration 9 each, once per burst of engine frames; a preview 2, a run's log 1 |
| why | fixed timers (6 s, 15 s, 20 s, 60 s) run whatever the streams do, and every engine frame reads the floor again | the streams write into the cache, the reads derived from the jobs are asked once per burst, and only the two reads above run on a timer |
| axe, serious and critical, the floor and a line's page | none | none |
| what loads first | one file of 427 KB (139 KB gzip) with every page's code and styles | 147.5 KiB gzip of JavaScript (`npm run budget`; the budget is 165 KiB), then the floor's own 12 KB of JavaScript and 3 KB of CSS, and the bundled font (88 KB, Latin): more than the core's page on a first visit, cached after it. Every other page loads when it is opened |
| requests to another host | Chart.js from a CDN, when the cost page opens | none: the font is served with the page, and charts are drawn in SVG |

In November axe found serious problems on both of the core's pages, mostly colour contrast, which
BeeverForge/beeverforge-oss#583 has fixed since; this run found none. Phones are the browser
suite's (`e2e/`): it asks the floor, a line's pages, the board and the product room at widths from
320 to 414 px, and holds that the floor fits them without scrolling sideways.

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
| `src/features/requirements/` | a product's requirements on a page of their own: what is valid today, filtered and counted, their history; one opened to its text, decisions, open questions and cards |
| `src/features/answer/` | every answer a person gives the floor, drawn the same wherever it is asked |
| `src/styles/tokens.css` | the design tokens, both themes |
| `docker/`, `image/` | the panel's image, and the tests that ask a container of it |
| `PRODUCT.md`, `DESIGN.md`, `.impeccable/` | the product record and the design direction this was built to |

## Checks

CI runs installation, typecheck, lint, unit tests, the production build, the dependency policy
(install scripts, advisories and every package's licence) and the Playwright suite on both Linux and
Windows for each pull request. On Windows, the browser and panel run natively and the core API runs
in WSL. Shellcheck runs on Linux. On Linux it also builds
the [image](#the-image), tests a container of it and runs the Playwright suite through it. The
required `check` passes only if both platforms, both browser runs and the image succeed. Each browser
run is cut into three parts that run side by side, each with a simulator of its own; to run one here,
`node scripts/ci-e2e.mjs --shard=1/3`. The initial
JavaScript budget includes the entry and all its static imports, separately gzipped: 165 KiB maximum
(147.5 KiB at `bbe5b20`).

```bash
npm run typecheck && npm run lint
npm test                # unit: the stream merge, a job's place on the line, no copied words
npm run e2e             # end to end against the simulator: the live floor, answering, the board,
                        # the product room, axe accessibility, phone widths (needs `npm start`)
npm run test:image      # needs Docker: builds the image and asks a container of it
npm run build           # the production bundle in dist/, with its THIRD-PARTY-NOTICES
npm run budget          # check the initial JavaScript after building
npm run names           # no name the core's guards refuse, the built files included, after building
npm run audit:policy    # no high or critical advisory without a reviewed exception
npm run licences        # every package's licence is compatible with Apache-2.0 (scripts/licence-reviews.json)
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

- **At parity, with differences kept on purpose.** [docs/PARITY.md](docs/PARITY.md) holds every
  capability of the core's `panel.html`: no row is `partial` or `missing`. The rows marked `changed`
  do the same job another way, each with its reason.
- **Not yet run against a real deployment.** The maintainer runs it scenario by scenario on a nightly
  release ([#19](https://github.com/BeeverForge/beeverforge-panel/issues/19)).
- **Not the default yet.** The core's compose file starts the image only when `.env.compose` turns
  it on ([#9](https://github.com/BeeverForge/beeverforge-panel/issues/9)), so a deployment that does
  not ask still serves `panel.html` until the switch
  ([#20](https://github.com/BeeverForge/beeverforge-panel/issues/20)).
- **What the stage proves, and what it does not.** CI's `stage` job puts the image in front of a
  real core, a real engine and a worker whose agent is a scripted harness that calls no model, and
  runs `e2e/stage/`: a card reaches the merge gate and is merged from the panel, a parked decision
  is answered, a held job is retried from the top, a paused job is retried at once, and a floor at
  rest asks about two requests a minute. It does not yet cover a stuck job or a production approval
  ([#22](https://github.com/BeeverForge/beeverforge-panel/issues/22), its third part); its forge and
  tracker are the core's local ones, on a throwaway repository, and no model is called; and it does
  not yet block a merge.
- **The product role's replies are the simulator's**, a few fixed patterns; a real deployment's
  come from its worker. Requirements, documents, the system map and the agenda are the rig's own.

## Licence

Apache-2.0, like the core: see [LICENSE](LICENSE) and [NOTICE](NOTICE). The packages the build
bundles keep their own licences: the build lists them, with their texts, in `THIRD-PARTY-NOTICES`
([the image](#the-image) carries it).
