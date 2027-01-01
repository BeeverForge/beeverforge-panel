# Releasing the panel

A release publishes the panel's image, `ghcr.io/beeverforge/beeverforge-panel`, for `linux/amd64`
and `linux/arm64`, with an SBOM and a build-provenance attestation, once neither architecture has a
HIGH or CRITICAL vulnerability with a fix ([the scan](IMAGE.md#the-scan)), and writes the release's
page on GitHub. Nothing else publishes it: not a merge, not a pull request. The core's compose file is
to name a release by its tag and digest, and the core's maintainers decide which (the core's
ADR-0059 D4).

**`main` is released every night**, as the core's is, by
[`.github/workflows/nightly-release.yml`](../.github/workflows/nightly-release.yml): the next patch
of the last release, when anything merged since it ([The night, by itself](#the-night-by-itself)).
A minor, a candidate, and a night the workflow could not finish are released
[by hand](#by-hand).

Only an admin of this repository, the team `release-managers` and the release App can create a
`v*` tag, and nobody can move or delete one. **A mistake uses up the version**, and the fix is the
next one.

## Versions

- **`x.y.z`, pre-1.0 semver.** The nightly release is the next patch of the last final tag
  (`0.1.1` after `0.1.0`), whatever `main` carries: below 1.0 the patch is the counter of the
  nights. A minor (`0.2.0`) is a release made by hand, when a maintainer decides the line moves.
- **The package declares exactly the tag without its `v`.** `package.json` and
  `package-lock.json` say `0.1.1` for the tag `v0.1.1`. The release workflow refuses a tag whose
  version the package does not declare.
- **Between releases, `main` declares the next night's patch as a development version**,
  `x.y.(z+1)-dev.0` after `vx.y.z`, so a build of `main` never claims to be a release it is not. A
  development version can never be tagged: a tag is `vX.Y.Z` or `vX.Y.Z-rc.N`.
- **A candidate (`-rc.N`) is optional**, for a change worth trying before everybody gets it. While
  `main` declares a candidate, the night releases nothing and waits for its final.

## Seven-day SemVer simulation (#477)

The panel compares the current patch plan with a recommendation. Only the existing plan
can publish. No simulation creates a proposal issue, changes a label, requests an approval
or writes a version. The release does not wait for the comparison or for Teams.

**The BVL says what each change does to the version**, beside its review and never as a part of its
verdict. The report reads it from the check `BVL PANEL Review` on the head of each merged pull
request. It takes the newest check of the BVL's own two Apps (`BVL` in `scripts/semver-pilot.ts` is
their numbers, and the rulesets name one of them), only when that check passed, and only when its
summary begins with a line about that commit and that pull request. A maintainer settles whatever
fails one of these, and the report says which one it was.

1. In Teams Workflows, create a flow that posts a webhook's Adaptive Card to the
   **Nightly Releases** channel. Store the HTTPS URL in the Actions repository secret
   `NIGHTLY_TEAMS_WEBHOOK`. Treat the URL as a credential.
2. In the BVL, an administrator turns the classification on: **Repositories**,
   `beeverforge-panel`, **Reviewer**, **Edit**, **Say what a change does to the version**, with
   what each level means for the panel. It counts from the version of the reviewer that is saved,
   so a pull request reviewed before then has no classification.
3. Set the repository variable `SEMVER_PILOT_START` to the activation time in UTC
   (`YYYY-MM-DDTHH:MM:SSZ`). The nightly report uses the half-open interval from that time until
   168 hours later. **To start the week again, set the variable to a new time.** Remove it to
   pause. Expiry never enables automatic version selection. The variable does not turn the BVL's
   classification on or off.
4. Run **Test the panel SemVer notification** from `main` to send a synthetic breaking
   change. Check delivery in the channel. This workflow has no release job.
5. The first automatic run that completes planning each night compares the same commit and previous
   tag as the release, excluding the release App's own merges. Check the Actions summary
   for all PRs, reasons, migrations and [maintainer feedback](../CONTRIBUTING.md#semver-simulation).
   A card links to the run and comparison. If delivery fails, inspect the simulation job.
   A manual release or a rerun sends no second card. If the plan fails (including red CI
   or a missing final tag), the simulation does not run. A candidate holds publication
   while the report still shows what the changes would require.
6. Record disagreements and the outcome on [#477](https://github.com/BeeverForge/beeverforge-panel/issues/477)
   before deciding whether to implement enforcement. No change to core is part of this test.

Missing, stale or uncertain evidence calls for review, including PRs the BVL reviewed before its
classification was turned on. Otherwise the highest impact wins. Stable versions increment
major for breaking changes, minor for new compatible capabilities and patch for fixes. During 0.x, compatible changes increment patch unless a
maintainer marks a feature as a milestone.
A milestone or breaking change increments minor. A breaking change always simulates a
release-manager approval. The pilot never proposes 1.0.0. Only internal changes suggest
skipping publication. An active candidate still holds the release.

## The night, by itself

`.github/workflows/nightly-release.yml` releases every night at 02:00 in Lisbon, or as soon after
as a run of it starts. Two things start the night
([#307](https://github.com/BeeverForge/beeverforge-panel/issues/307)):

- **The night's trigger.** A scheduled function in BeeverForge's cloud account
  (`beeverforge-infra`, `distribution/aws`) calls `workflow_dispatch` on the workflow at 02:05 in
  Lisbon, as a GitHub App of its own whose one permission is `Actions: Read and write`. Its run is
  the night's only while the repository variable `NIGHTLY_TRIGGER` names the App's bot,
  `<app-slug>[bot]`, the actor GitHub gives a dispatch the App sends: the first attempt of a
  `workflow_dispatch` whose actor is the login it names, in any letter case. While it is empty, as
  it is until an admin names the bot ([One-time setup](#one-time-setup-done-once-by-an-admin)), no
  dispatch is the night.
- **GitHub's schedule, the fallback.** GitHub's scheduler starts a run late when it is busy and
  drops some: it has created one run a night, 7 to 14 hours late, and on some days none. So the
  workflow asks for a run at minute 17 of every hour from 01:00 to 09:00 UTC (`17 1-9 * * *`; 02:00
  in Lisbon is among those hours in summer and in winter).

`node scripts/nightly-release.ts due` holds both alike: it lets through the first of these runs
that starts after 02:00 in Lisbon, however late, and stops every later run of that night. The run
that takes a night also looks at the night before: when no run went past `due` then, it says so in
the issue `The nightly release did not start`.

A maintainer starts the same release now from **Actions → nightly release → Run workflow**, on
`main`. A run a person starts is always due, and once it has planned it takes its night as the
others do.

**Whose go a run has.** The night needs none: the first attempt of a scheduled run, or of the
trigger's run. Every other run (one a person starts, a night a person or the trigger's App starts
again, a dispatch by an account `NIGHTLY_TRIGGER` does not name) has the go of whoever may tag:

- an admin's start is a go, because the admin role may create the tag by hand;
- anybody else's waits in the job `go`, before the release writes anything (its tracking issue, a
  pull request, a tag): its environment `release-by-hand` asks the team `release-managers` for a
  review, and the run goes on once one of them approves it on the run's page. Being able to write
  here is not being allowed to tag. A go refused is said in the issue `The nightly release did not
  start`.

**Re-running some of the jobs does not ask for the go again**: GitHub reuses the outputs of the
jobs it does not run again, `plan`'s go with them, and the job `go` run again alone passes on that
reused answer. So `plan` says the attempt it decided the go in, and each job that writes (the
tracking issue, and every job that writes as the App) first asks whether its own attempt is that
one (`node scripts/nightly-release.ts rerun`). An attempt that re-ran failed jobs, or a job
picked by hand, goes on only when an admin started it; anybody else's stops before it writes, and
says to **re-run all jobs** instead, so that `plan` reads who started it and `go` asks a release
manager again.

What a run does:

1. **It plans.**
   - Nothing merged since the last release but the release's own pull requests: the run ends
     green and says so. A candidate declared on `main`: it waits for the final.
     [Releases frozen](#freezing-releases): it ends green and says so.
   - `main` declares a final version that has no tag, which a release stopped after its version
     pull request merged leaves: it stops, and says so ([By hand](#by-hand) finishes it).
   - Otherwise the version is the next patch of the last final tag, and `main`'s CI has to be
     green on the commit the release starts from; its job `image` scans the image as the release
     does, for `amd64` alone: `arm64` is first scanned by the release. CI never cancels a run of `main`, so a merge while the night waits does not take that
     result away.
   - **A red CI on that commit is run again once**, its failed jobs alone, because a test that fails
     now and then should not cost a night. When it fails again nothing is released. The rerun is one
     for the commit: a CI that a person or an earlier run already ran again is not run a third time,
     and one that somebody cancelled is not run again at all. The wait for CI, its rerun included, is
     an hour at most.
   - A run a person started waits for its go here. Then the release opens its tracking issue,
     `Release x.y.z`.
2. **The version pull request**, `The package declares x.y.z`, from `version/x.y.z` to `main`, as
   the release App: `package.json` and `package-lock.json`, the version alone. Its description
   names [#218](https://github.com/BeeverForge/beeverforge-panel/issues/218), what a release's pull
   request may contain, with a closing word. **The BVL reviews it against #218 as it does any pull
   request** ([Semantic review](../CONTRIBUTING.md#semantic-review)), and so it does the development
   version's. It merges when every check of its head passed and the review passed, and never
   otherwise:
   - a check that fails is run again once, and a second failure stops the release. The BVL reviews
     once `check` has passed and gives no answer while it is red, so a rerun that turns it green is
     what gets the change reviewed;
   - the review not passing stops the release;
   - `main` moving while it is checked stops the merge, so the commit tagged is the tree every
     check ran on. The pull request is built again from `main`, once.
3. **The tag** on the merge commit, pushed by the App once `scripts/release-version.mjs` accepts
   it. [`release.yml`](../.github/workflows/release.yml) publishes it as it does a tag pushed by
   hand, and the run waits for it and checks that the release is **Latest**.
4. **`main` declares the next development version**, in a second pull request of the App, merged
   the same way, and the tracking issue is closed.

Every result is written in the release's tracking issue, `Release x.y.z`.

**Why three steps for each pull request.** The App's token lasts one hour, and a pull request's
checks here can last longer: CI runs the browser suite on Windows, and the review starts when CI's
`check` passed. So an App token is made just before the pull request is opened and just before it
is merged, and the wait between them reads with the workflow's own token. Neither of those two can be
the workflow's own token: a pull request it opens starts no CI, and a merge it makes starts no CI
on `main`, which the next night's plan would then find missing.

**What the network drops is tried again, and nothing else.** `git fetch`, the push of the version
branch and of the tag, and the script's reads of GitHub run up to four times, 15, 30 and 60 seconds
apart. A step that writes is never run twice: a comment, a pull request, a merge, a rerun.

**A night that cannot release says why in an issue**, and takes no further step: before the
release has a tracking issue (a CI on `main` that stays red, a release left half made, a go refused), in the
issue `The nightly release did not start`, one comment a night; after that, in the tracking issue, which then
stays open.

**It does not lock `main`.** A pull request that merges after the version pull request is not in
that night's release. Which release the core's compose file names stays the core's maintainers'
decision.

## Freezing releases

**One switch stops every release, whoever starts it**: the tag ruleset `release freeze`, which
forbids creating a `v*` tag and which nobody bypasses, admins included. It is kept disabled, and
then it changes nothing. Switching off the workflow `nightly release` is not a freeze: it stops the
night alone, and a release manager who does not know still tags by hand.

**To freeze, or to lift it**, an admin changes the ruleset in Settings → Rules → Rulesets, or with
`active` to freeze and `disabled` to lift:

```bash
id=$(gh api "repos/BeeverForge/beeverforge-panel/rulesets?targets=tag" \
  --jq '.[] | select(.name == "release freeze") | .id')
gh api -X PUT "repos/BeeverForge/beeverforge-panel/rulesets/$id" -f enforcement=active
```

Tell the release managers when you do: by hand, all they would see is GitHub refusing the tag. The
core has a ruleset of the same name, and each repository is frozen on its own.

**While releases are frozen:**

- **A run ends green and releases nothing**, whoever started it, and says why. It has taken its
  night: a freeze lifted in the morning releases nothing by itself that day, and the next night
  releases what `main` carries then. To release before it, start the workflow by hand.
- **A release already on its way stops** just before its version pull request opens, or just before
  it merges. A pull request that is open stays open, and the next run takes it up again.
- **A tag pushed by hand is refused**, a candidate's too.

`scripts/nightly-release.ts` reads the ruleset before it writes anything. When it cannot read it,
or finds none of that name, the release stops and says so: neither is read as "not frozen".

**What a freeze does not stop:** a tag that was pushed before it, which `release.yml` goes on to
publish; and an admin who disables it. It stops a release made by mistake, or without knowing.

**Enabled between the merge of a version pull request and its tag**, it leaves `main` declaring a
final version that has no tag. Every night then fails on that version, frozen or not, and says so in
the issue `The nightly release did not start` without naming the freeze. Lift it, then finish that
release [by hand](#by-hand) from step 3: until it is lifted the tag is refused. Or revert the
version pull request, and the nights end green again.

## By hand

For a minor, a candidate, or a night the workflow could not finish:

1. Choose the version: `X.Y.Z`, or `X.Y.Z-rc.N` for a candidate.
2. Declare it, in a pull request of its own:

   ```bash
   npm version <version> --no-git-tag-version
   ```

   A release the night left half made has declared it already: start from step 3.
3. When it has merged and the checks of the merged commit have passed, ask whether the tag you are
   about to create would be accepted:

   ```bash
   git fetch origin
   git switch --detach origin/main
   node scripts/release-version.mjs v<version>
   ```

4. Tag that commit and push the tag:

   ```bash
   git tag -a v<version> -m "BeeverForge panel <version>"
   git push origin v<version>
   ```

5. Watch the [`release` workflow](../.github/workflows/release.yml) to the end. It publishes nothing
   unless the tag matches the package, the image's tests pass, and neither architecture of the
   image it built has a HIGH or CRITICAL vulnerability with a fix.
6. A new package may be private, and then the `pullable` job fails: the first release is when that
   shows. In the organisation's packages, open `beeverforge-panel`, **Package settings**, **Change
   visibility**, **Public**, and re-run the failed jobs.
7. Declare the next development version, `x.y.(z+1)-dev.0` after a final, in a pull request of its
   own, as step 2 does.

## What a release publishes

- **The image**, tagged with the release's own tag. A final release also moves `X.Y` and `X`; a
  candidate moves neither. Nothing is tagged `latest`.
- **The release's page**, written by the last job of `release.yml`: the reference for the core's
  compose file, `ghcr.io/beeverforge/beeverforge-panel:v<version>@sha256:<digest>`, the core's API
  the panel was built against (`contract/core-ref`), then GitHub's generated notes, which list the
  pull requests merged since the release before. A final is Latest by GitHub's own rule (the newest
  and highest version); a candidate is a pre-release, and never Latest. A page that exists already
  is left as it is.

**What is published is what was scanned.** The release builds both architectures into a registry on
its runner, which publishes nothing, and scans each of them there by the digest of their index
(`scripts/image-scan.bash`). Only then does it sign in to `ghcr.io` and copy that index, unchanged,
under the release's tags; it reads each tag back and stops when one names any other digest. The
attestation, the pull without signing in and the release's page all name that digest. Building again
to publish could have taken other packages than the ones scanned: every build brings the base's
packages up to date ([where the image's packages come from](IMAGE.md#where-its-packages-come-from)).

To check the attestation:

```bash
gh attestation verify oci://ghcr.io/beeverforge/beeverforge-panel:v<version> \
  --repo BeeverForge/beeverforge-panel
```

**What a release does not check.** The tests run on an `amd64` image built before publishing, and
the published images are built again: the base images are named by version line, not by digest, and
every build takes the newest of the base's packages, so the two builds can differ. The scan runs on
the published images themselves, both architectures. The `arm64` image is not tested.

### When a release goes wrong

- **A tag whose run failed half way**: the version is used up. Never re-push the tag or publish
  under it again. Fix on `main`, and the next release carries it.
- **A release that ships a defect**: the next night's release fixes it.
- **A scan that finds a vulnerability with a fix**: nothing was published, and the version is used
  up. [When the scan fails](IMAGE.md#when-the-scan-fails) says what to do; the next release scans
  again.

## One-time setup (done once, by an admin)

- **Three tag rulesets on `v*`:**
  - `release tag creation` forbids creating a tag, and lets three actors through: the admin role,
    the team `release-managers`, and the release App.
  - `release tags are frozen` forbids updating and deleting one, with no bypass at all.
  - `release freeze` forbids creating one, with no bypass at all, and is kept **disabled**: enabled,
    it stops every release ([Freezing releases](#freezing-releases)). Keep its name: the nightly
    release finds it by name, and stops when there is none.
- **The release App**, `beeverforge-release`, installed on this repository as well as on the core's
  (an organisation owner installs it). It is the actor the nightly workflow writes as, with
  `contents: write`, `pull requests: write`, `actions: write`, and `checks` and `commit statuses`
  read. It is a bypass actor of `release tag creation` and of no other ruleset: its pull requests
  merge under `main`'s rules like anybody's.
- **The BVL's App**, installed on this repository by an organisation owner, with its reviewer in
  **Gate** mode and the check named `BVL PANEL Review`. `REVIEW` in `scripts/nightly-release.ts` is that
  name, and `REVIEW_APPS` the two Apps the release takes the check from, and no other:
  `bvl-beeverforge`, and `beeverforge-verification-lab`, which the reviews move to in January 2027.
  The rulesets name one of the two, and `main` merges on that one alone.
- **The environment `release`**, deployed from `main` only, holds the App's id as the variable
  `RELEASE_APP_ID` and its private key as the secret `RELEASE_APP_PRIVATE_KEY`. A workflow on
  another branch cannot read the key.
- **The environment `release-by-hand`**, deployed from `main` only, where a release a person
  started waits for its go. Its one rule is a required review by the team `release-managers`, and
  nobody else. It holds no secret. `node scripts/nightly-release.ts go` reads it before the job
  names it, and stops the release when it asks nobody or anybody besides that team: GitHub would
  create an environment a job names and nobody made, with no rule, and let the run straight
  through.
- **The night's trigger** ([#307](https://github.com/BeeverForge/beeverforge-panel/issues/307),
  [#319](https://github.com/BeeverForge/beeverforge-panel/issues/319)), in this order:
  1. **A GitHub App of its own**, made in the organisation, with one permission, `Actions: Read
     and write` (GitHub adds `Metadata: Read-only` to every App), and no webhook. It is not the
     release App, which can tag and merge: this one can start a workflow and cannot push, tag,
     merge or comment, and the run it starts still answers to `due` and to `main`'s rules.
  2. **Installed on this repository and the core's alone** (an organisation owner installs it, on
     selected repositories only).
  3. **Its private key in BeeverForge's cloud account** (`beeverforge-infra`, `distribution/aws`),
     as a secret the scheduled function alone reads, and rotated there: a new key is made on the
     App's page and put in the secret, then the old one is deleted from the App. Neither the key
     nor a token of the App is kept in this repository. Each night the function mints an
     installation token that lasts one hour and holds `actions: write` on this repository alone.
  4. **The repository variable `NIGHTLY_TRIGGER`** (Settings → Secrets and variables → Actions →
     Variables), set to the App's bot, `<app-slug>[bot]`: the actor GitHub gives a dispatch the
     App sends. Only an admin can set a repository variable. Never set it to
     `github-actions[bot]`, the actor of a dispatch made with any workflow's own token: every run
     stops at `due` while it names that, and says why in the issue `The nightly release did not
     start`.
  5. **Then, and not before, the function's schedule** in `beeverforge-infra` (`distribution/aws`,
     its switch `nightly_trigger`): at 02:05 in Lisbon the function posts `{"ref":"main"}` to
     `/repos/BeeverForge/beeverforge-panel/actions/workflows/nightly-release.yml/dispatches` as the
     App. Turned on before the variable names the App's bot, its dispatch is the start of somebody
     who is not an admin: it waits in `release-by-hand` for a release manager, and since one
     release runs at a time (`concurrency`), the night's scheduled run waits behind it.

  To turn the trigger off, turn the function's schedule off first, then empty the variable: an
  empty variable is the workflow as it was before the trigger, the schedule alone.
