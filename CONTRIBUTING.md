# Contributing

Contributions are welcome, and the bar is the one the codebase already holds itself to. This
guide applies the [BeeverForge OSS contribution guidelines](https://github.com/BeeverForge/beeverforge-oss/blob/main/CONTRIBUTING.md)
to the panel's own tools and tests.

## Setting up: from a clone to a green suite

Use Node 24 LTS, npm 11.17 or later, and Git. `.nvmrc` names the Node version, and npm refuses
another major (`engines` in `package.json`, with `engine-strict` in `.npmrc`). Install dependencies
from the lockfile using the reviewed install scripts, then run the local checks:

```bash
git clone https://github.com/BeeverForge/beeverforge-panel.git
cd beeverforge-panel
npm run setup
npm run typecheck
npm run lint
npm test
npm run build
npm run audit:policy
npm run licences
```

`npm run setup` runs `npm ci`, checks the install-script policy, and runs the scripts explicitly
approved in `package.json`. Do not bypass that policy to make an installation work.

`npm run licences` fails when a package in the tree is under a licence that is not compatible with
Apache-2.0, or states none. A weak copyleft (MPL, OFL, EPL, CDDL) passes only for a package used as
published, named in `scripts/licence-reviews.json` with its licence, its tree and the reason; a dependency
that needs one says so in its pull request. `scripts/licences.ts` lists what passes as it is.

`npm run build` writes `dist/THIRD-PARTY-NOTICES`, the licence and notice files of every package
whose code or files the bundle holds, and the image carries it. A package in the bundle that ships
no licence file fails the build, by name: use a release of it that ships one, or replace it.

The browser suite runs on the **stage**: a real core, a real engine and a worker whose agent calls no
model, started from an empty environment. It installs the core at the revision pinned in
`contract/core-ref`; a separate core checkout is not required. The stage needs Linux, Python 3.12 or
later with `venv` and pip, Git, curl, and access to GitHub and the Python package index; the suite needs
Chromium. From the panel checkout, on Linux:

```bash
npx playwright install chromium    # add --with-deps where the system lacks its libraries
npm run build
npm run e2e:stage                  # starts the stage and the panel, runs every spec, stops both
```

On Windows the stage runs in WSL, and Node, the panel and the browser on Windows:

```powershell
npx playwright install chromium
npm run build
wsl bash scripts/stage.bash up
npx vite preview --host 127.0.0.1  # terminal 2: the build on :4173, in front of the stage
$env:PANEL_URL = "http://127.0.0.1:4173"
npx playwright test --config playwright.stage.config.ts
wsl bash scripts/stage.bash down
```

CI's `stage` job does the same through the panel's image, and the required `check` waits for it. **A new
browser test goes in `e2e/stage/`, and in one of the parts that job runs in** (`specs` in `ci.yml`): one
left out of either would run nowhere, so a unit test refuses it.
To write one against a stage that stays up, and for how a card chooses its outcome and which states the
stage cannot reach, read [stage/README.md](stage/README.md).

To use the panel by hand, `bash scripts/stage.bash up` and `npm run dev`
([Run it](docs/DEVELOPMENT.md#run-it)). `npm run dev:live` serves the panel in front of [a core of your
own](docs/DEVELOPMENT.md#in-front-of-a-core-of-your-own), which is the way on macOS, or of a
deployment: the address is `PANEL_API` in `.env.live` (`http://127.0.0.1:8787`), and the environment's
`PANEL_API` wins over it.

## The contract

The panel is a client of the core's public front-end API
([`the-front-end-api.md`](https://github.com/BeeverForge/beeverforge-oss/blob/main/docs/reference/the-front-end-api.md))
and reads nothing else. `contract/` holds that API's description as one commit of the core has it,
the commit named in `contract/core-ref`; the generated types in `src/api/generated/` and the stage's
core come from the same commit. [contract/README.md](contract/README.md) lists the files.

- **A read, a field or a word the panel needs and the core does not publish is added in the core
  first**, as a contract any front end may read, in a pull request there. Then it is pulled here:

  ```bash
  npm run contract:pull -- <commit, tag or branch of the core>   # the files and core-ref
  npm run gen:types
  npm run typecheck
  ```

- **Nothing in `contract/` or `src/api/generated/` is edited by hand**: the commands above write
  both. `contract/README.md` is the one file there written by a person.
- **To try a core change before it merges**, start the stage on its commit, which has to be on GitHub:
  `STAGE_CORE_REF=<full commit hash> bash scripts/stage.bash up`. One that is still in your checkout is
  tried by hand, with [the core running from there](docs/DEVELOPMENT.md#in-front-of-a-core-of-your-own).

On Linux, `bash scripts/box-e2e.bash` builds the panel and runs the browser suite in one command, on a
stage in a temporary directory, and stops everything it started when it ends. Arguments go to
`playwright test`, so `bash scripts/box-e2e.bash e2e/stage/<name>.spec.ts` runs one spec, and a path that
names no spec is refused. It is how the factory's box runs the browser suite. By CI's times the whole
suite takes 24 to 30 minutes on one machine: a gate that runs it needs a limit above that, or names a
few specs.

CI runs the platform and browser checks on Linux; Windows is switched off in its matrix
([Checks](docs/DEVELOPMENT.md#checks)). It also runs ShellCheck
for the stage, the image's settings script and its scan. Run `npm run lint:sh` when ShellCheck is
available. After changing `docker/`, `index.html`, `public/` or the router's addresses, run
`npm run test:image`, which needs Docker, and [the scan](docs/IMAGE.md#the-scan) on the image you
built, with `--pull --no-cache` so it holds today's packages (the scan runs on Linux, or WSL, on x86_64
or aarch64); CI also runs the browser suite through [the image](docs/IMAGE.md). Report any checks you
could not run; do not treat a unit-test pass as proof of the browser or live-service behaviour.

## Reading the system first

Before changing behaviour, find the test that states the property you intend to change. Read the
relevant source and these maps:

| Document | What it covers |
|---|---|
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Running the panel from source, the stage, the source layout and the checks |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it stays live, the contract, the server's words, and the names the core refuses |
| [docs/IMAGE.md](docs/IMAGE.md) | The image: its settings, what it answers and what it passes on |
| [docs/STATUS.md](docs/STATUS.md) | What is proven and what is not, and the measurements beside the core's page |
| [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md) | Product intent and design direction |
| [contract/README.md](contract/README.md) | The core's contract the panel is built against, and how to move it |
| [docs/PARITY.md](docs/PARITY.md) | Every capability of the core's `panel.html`, where it is here, and the issue for each gap |
| [docs/RELEASING.md](docs/RELEASING.md) | How the panel and its image are released |

After adding a row to an area table of `docs/PARITY.md` or changing its outcome, run
`node scripts/parity-summary.ts --write`: it counts the Summary table again, and a unit test fails when
the two disagree. A merge conflict in the Summary is resolved by running it too, never by hand.

## The house rules, short

- **Run typecheck and lint before the tests.** Investigate failures rather than rerunning them
  until they pass. Order-dependent failures can reveal state leaks.
- **Prove a new guard can fail.** Deliberately break the property it checks, confirm the test goes
  red, and restore the change before finishing. Do not leave a mutation in the working tree.
- **A guard reads the thing, not text about the thing.** Exercise behaviour or parse the actual
  data where possible. A text search that also matches a comment can pass while the property is
  broken.
- **Failures speak by name.** User-facing failures should explain the cause and a remedy, rather
  than silently doing nothing or exposing a raw error.
- **Comments say why.** Keep the reasoning and relevant measurements behind a non-obvious
  decision; avoid comments that merely repeat the code.

Tests must not depend on a contributor's credentials or private local data. Optional external
services should not make test collection fail on a clean machine. Use synthetic fixtures and
make missing prerequisites explicit.

## Issues and their priority

**Every open issue carries one priority label, `p0` to `p5`, and work is taken in that order.**
The rule is the core's, and it applies here as written:
[PRIORITIES.md](https://github.com/BeeverForge/beeverforge-oss/blob/main/docs/PRIORITIES.md) says
what each label means, the six questions that choose one, and who may set `p0`. One thing to
translate: an issue of this repository blocks the BEP, the BeeverForge Enterprise Platform, when an
open issue there names it as `beeverforge-panel#<n>`, so that is the term to search for. Label an
issue when you open it, and give it no milestone: [epic #2](https://github.com/BeeverForge/beeverforge-panel/issues/2)
holds the plan, and the label says how soon.

## SemVer simulation

During the [one-week pilot](docs/RELEASING.md#seven-day-semver-simulation-477) a nightly report says
which version the merged changes call for. The BVL classifies each pull request beside its
[review](#semantic-review): `major`, `minor`, `patch` or `none`, with the reason and any migration,
or `review` when it is not sure. The review verdict stays separate.
Only a passing review on the merged PR head counts. A label cannot select a release.

An administrator of the BVL turns the classification on: **Repositories**, `beeverforge-panel`,
**Reviewer**, **Edit**, **Say what a change does to the version**. A pull request reviewed before
that has none, and the simulation asks a maintainer for one. An admin of this repository starts the
week, or starts it again, by setting the variable `SEMVER_PILOT_START`.

To correct the simulation or settle a `review`, a repository maintainer with the maintain or admin
role can leave a single-line PR comment. The simulation reads comments when it runs. Use `/semver <full PR head SHA>
<impact> <reason>` with a reason of up to 300 characters. Choose `major`, `minor`, `patch`,
`none`, `review` or `milestone` (a compatible feature worth a new beta line). The latest
eligible comment for that SHA wins. The nightly summary shows both assessments.
A new push requires a new review and invalidates earlier corrections.

## Pull requests

Keep pull requests small and focused. Target `main`, and use the
[pull request template](.github/pull_request_template.md) to describe the behaviour, why it
changed, what fails without the change, and the checks you ran. State what you measured, not
just which files changed.

Name each new runtime dependency and why the panel needs it in the template's **New runtime
dependencies** section. CI checks this. Explain any unrun tests or outstanding manual or
live-service validation in the pull request.

## Semantic review

The BeeverForge Verification Lab (BVL) reviews every pull request that is not a draft, once CI's
`check` has passed on its head. It reads the change against what was agreed, and leaves one comment
with its findings and the check `BVL PANEL Review` on the commit. Each push is reviewed again. While
`check` is running or red, the review waits.

What was agreed is a linked issue, or a comment on it, by somebody who can write to this repository
or by the BeeverForge factory app. Without one, the pull request's own description counts when its
author can write here, so say in it what the change has to do.

`check` and `BVL PANEL Review` are required on `main` and on `release/*`, and the rulesets take
`BVL PANEL Review` from the BVL's GitHub App alone. In January 2027 the reviews move from one App,
`bvl-beeverforge`, to another, `beeverforge-verification-lab`: the rulesets name the one that counts
now, and a check of the other does not let a merge through. Only a pass does: changes requested, an
inconclusive review and one that could not finish do not. The review replaces
required human approvals: the rulesets require zero approvals, and a person presses merge. The
nightly release's own pull requests are reviewed like any other
([docs/RELEASING.md](docs/RELEASING.md)).

A maintainer asks for another review in the BVL, on the repository's page, with **Review again**.
What the review checks is edited there too, with versions.

**The Opus review is off.** Its workflow, `.github/workflows/opus-semantic-review.yml`, is kept
disabled so that the panel can go back to it: enable the workflow, require `opus/semantic-review` in
both rulesets in place of `BVL PANEL Review`, and make the nightly release wait for
`opus/semantic-review` again, as it did before #524. The [SemVer simulation](#semver-simulation) reads
the BVL alone, so it would need its reader of the Opus review's comment back too (#478 added it).

## Licensing

This project is Apache-2.0 ([LICENSE](LICENSE)). Under Apache-2.0 §5, unless you explicitly say
otherwise, a contribution submitted for inclusion is under the same terms. There is no
contributor licence agreement to sign. You retain copyright in your contribution.

Copyright notices and the [NOTICE](NOTICE) file travel with the code under Apache-2.0. The code
may be forked and redistributed, but the licence does not grant rights to the BeeverForge name,
logo or marks.
