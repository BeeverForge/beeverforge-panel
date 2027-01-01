# Developing the panel

How to run the panel on your machine, what it runs against, and what CI checks. The rules for a
pull request are in [CONTRIBUTING.md](../CONTRIBUTING.md); how the panel works inside is in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

Node 24 LTS (`.nvmrc` names it, and npm refuses another major), npm 11.17 or later, and something for
the panel to stand in front of: the [stage](#the-stage), or [a core you run
yourself](#in-front-of-a-core-of-your-own).
[CONTRIBUTING.md](../CONTRIBUTING.md) has the checks to run before a pull request.

```bash
npm run setup                   # npm ci, then only the reviewed install scripts
bash scripts/stage.bash up      # a real core and engine on :18787, a minute or more
npm run dev                     # the panel on :5173, in front of it
bash scripts/stage.bash down    # stops the stage and deletes what it wrote
```

The stage needs Linux, Python 3.12 or later, Git and curl. **On Windows** it runs inside WSL, from this
same checkout: `wsl bash scripts/stage.bash up`. Node, the panel and the browser stay on Windows, and
reach it at the same address. It refuses to start when the shell holds a deployment's, a forge's or a
model provider's variables, and says which; `env -i PATH="$PATH" HOME="$HOME" bash scripts/stage.bash up`
starts it with none. **On macOS** the stage does not run, and the core does: put the panel in front of
[a core of your own](#in-front-of-a-core-of-your-own). What a Mac goes without is the stage's
ready-made world and running the browser specs, which CI runs on every pull request.

Open <http://127.0.0.1:5173/>. The dev server listens on `127.0.0.1` on every machine: Vite's own
default, `localhost`, is `::1` alone on Windows 11 with Node 24, where `127.0.0.1:5173` was refused
([#235](https://github.com/BeeverForge/beeverforge-panel/issues/235)).

To try the panel against a change to the core before it is merged, name its commit, which has to be on
GitHub: `STAGE_CORE_REF=<full commit hash> bash scripts/stage.bash up`. Only the browser specs need
that. A change that is still in your checkout is tried by hand with the core running from there, as
follows.

### In front of a core of your own

The core runs from a checkout on Linux, on macOS and inside WSL. Its guide,
[One machine](https://github.com/BeeverForge/beeverforge-oss/blob/main/docs/setup/one-machine.md),
says how to install it and register a repository. With the `temporal` command on the PATH, `up` starts
the engine and the worker too; without it the panel works, and the merge gate, pause and resume are
off. Then:

```bash
beeverforge up          # in the core's checkout: the core on :8787
npm run dev:live        # here: the panel on :5173, every /api call to :8787 (.env.live)
PANEL_API=http://127.0.0.1:9000 npm run dev:live   # a core on another address
```

**Nothing there is scripted**: its agent is the one you are signed in to, a job spends its tokens, and
the pull request is made in the repository you registered. `npm run dev:live` stands in front of a
deployment (`docker compose up`) the same way.

The dev server passes `/api`, `/auth`, `/healthz` and `/readyz` to that address, the sockets
included, so the browser talks to one origin as it does through [the image](IMAGE.md).

## The stage

The core's API at `contract/core-ref`, a real engine and a real worker, on one machine and under a
directory of its own, with nothing simulated but the agent: it is a scripted harness that calls no
model. Its forge, tracker and board are the core's local ones, on throwaway repositories.
[stage/README.md](../stage/README.md) says what it starts, and which states it cannot reach.
A second core there knows a person who may only read, as whom `e2e/stage/read-only.spec.ts` walks every
page: a control that changes something is offered to nobody the server would refuse
([What a person may do](ARCHITECTURE.md#what-a-person-may-do)).

It has six projects. `stage` and `release` are empty, and a card put in their queue is picked up: within
three minutes, or at once with **Pick up the next card now** on the line's page.
`harbour-ledger`, `tidepool-mobile`, `quarry-api` and `atlas-docs` are the synthetic world
(`stage/world/`). All four have sample cards and pickup turned off. Start a card manually to run it.
Only `harbour-ledger` and `tidepool-mobile` have sample requirements in `stage/world/requirements/`.

**A card chooses its outcome in its own text**, with a line `scripted-outcome: <name>` in its
objective. With no such line it is delivered: it stops at the merge gate, and waits for a person.

| To see | write |
|---|---|
| a card at its merge gate | nothing |
| a decision that waits for a person | `scripted-outcome: decides` |
| the merge gate after the review rejected it | `scripted-outcome: rejects` |
| a job paused by a usage limit | `scripted-outcome: pauses` |
| a job held for a person | `scripted-outcome: holds` |
| a job that is stuck, after 36 seconds | `scripted-outcome: hangs` |
| a production approval | nothing, on `release`: merge it, then approve as `operator` with `test-password` |

The stage took the place of a simulator, a core without an engine beside it, and the seed that filled
them, as the core's ADR-0059 D8 decided
([#21](https://github.com/BeeverForge/beeverforge-panel/issues/21)).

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
Shellcheck. Windows is switched off in the matrix of `platform`, not removed: adding `windows-latest`
back to the list runs those checks there again. The image and the stage are Linux alone.

Two more jobs run beside it. `image` builds the [image](IMAGE.md), tests a container of it and
[scans](IMAGE.md#the-scan) it.
`stage` runs the browser tests, the specs of `e2e/stage/`, through the image on the
[stage](../stage/README.md), in parts that run side by side, each with a stage of its own. Each part
names its specs in `ci.yml`, and a new spec is added to one of them: a unit test refuses a spec that no
part names. To run one spec here, `node scripts/ci-stage.mjs e2e/stage/<name>.spec.ts` (Linux, or WSL).
The required `check` passes only if `platform`, `image` and `stage` all succeed, in every part. The
initial JavaScript budget includes the entry and all its static imports, separately gzipped: 165 KiB
maximum (162.9 KiB on 29 December 2026).

`e2e/stage/product-speed.spec.ts` holds the product room's speed budgets
([#225](https://github.com/BeeverForge/beeverforge-panel/issues/225)): a first visit usable in under 2
seconds, a return in under 1, an action answered in under 100 ms, and a sent message on screen in the same
task as the key press. `e2e/stopwatch.ts` says what each is timed from and to, and on what network. A budget
holds the best of five runs, because a slow runner adds time to most of them and a slower panel to all. The log
has the five and their middle, of a green run too: read there whether the panel is getting slower.

**In Firefox and WebKit** the product room's walk runs only when somebody starts it, in `by-hand.yml`: from
Actions, or by pushing a branch to `by-hand/<name>`. It holds no merge. WebKit is Safari's engine, not Safari.

**With NVDA** the same workflow has the product room said on a Windows runner (`nvda/product-room.mjs`): a sent
message, the role at work, an answer as it lands and not while it is written, a proposal's button, a question
opened in place, a connection that drops. What was said is in the run's artifact `by-hand-nvda`, to be read by a
person. `node nvda/product-room.mjs --rehearse` runs the same steps on any machine after a build, with nothing
listening.

```bash
npm run typecheck && npm run lint
npm test                # unit: the stream merge, a job's place on the line, no copied words
npm run e2e:stage       # end to end on the stage: a job from its card to its merge, every answer a
                        # person gives, the floor, the board, the product room, phone widths, axe
                        # accessibility (Linux, or WSL; needs a build, and starts the stage itself)
npm run test:image      # needs Docker: builds the image and asks a container of it
npm run build           # the production bundle in dist/, with its THIRD-PARTY-NOTICES
npm run budget          # check the initial JavaScript after building
npm run names           # no name the core's guards refuse, the built files included, after building
npm run audit:policy    # no high or critical advisory without a reviewed exception
npm run licences        # every package's licence is compatible with Apache-2.0 (scripts/licence-reviews.json)
```

`PANEL_IMAGE=<tag> node scripts/ci-stage.mjs` runs the browser suite through an image.
`e2e/stage/image.spec.ts`, which holds the image's Content-Security-Policy in a browser, runs only with
it.

## The README's pictures

The pictures in `docs/screens/` and the README's video, attached to
[#491](https://github.com/BeeverForge/beeverforge-panel/issues/491), are of the synthetic projects, drawn
while a simulator played the factory. The scripts that drew them drove that simulator and went with it
([#21](https://github.com/BeeverForge/beeverforge-panel/issues/21)), so nothing here draws them again.

`node scripts/capture.mjs [out-dir]` takes screenshots of the main pages for a review, on a desktop
and a phone, of the panel in front of the stage.
