# Where the panel stands

**Released, and what a deployment opens.** The panel reaches a deployment as an
[image of its own](IMAGE.md), serving the built files and passing everything else to the core on
the same origin. A [release](RELEASING.md) publishes it, and `main` is released every night once
anything merged: the first was
[`v0.1.0`](https://github.com/BeeverForge/beeverforge-panel/releases/tag/v0.1.0), and the newest is
[Latest](https://github.com/BeeverForge/beeverforge-panel/releases/latest), whose page names its
image by digest. The core's compose file names one release of it, pinned by digest, as the service
`panel` ([#9](https://github.com/BeeverForge/beeverforge-panel/issues/9)); the core's maintainers
move that pin, so it can be behind the newest release. From the core's `v0.4.0` on, that service is what
a deployment opens, with nothing written ([#20](https://github.com/BeeverForge/beeverforge-panel/issues/20)). The work is tracked in
[epic #2](https://github.com/BeeverForge/beeverforge-panel/issues/2), and each issue's priority
label says how soon ([CONTRIBUTING.md](../CONTRIBUTING.md#issues-and-their-priority)).

## Known gaps

- **At parity, with differences kept on purpose.** [PARITY.md](PARITY.md) holds every
  capability of the core's `panel.html`: no row is `partial` or `missing`. The rows marked `changed`
  do the same job another way, each with its reason.
- **Run against a real deployment, but for two scenarios.** The maintainer drove it scenario by
  scenario on `v0.1.7` and `v0.1.8`, with the usage limit simulated on the harness
  ([#19](https://github.com/BeeverForge/beeverforge-panel/issues/19)). Not driven there yet: the
  merge gate's "address comments" ([#471](https://github.com/BeeverForge/beeverforge-panel/issues/471))
  and a production approval and release
  ([#472](https://github.com/BeeverForge/beeverforge-panel/issues/472)).
- **There is no way back to `panel.html`.** The core's `v0.4.0` was the last release that could go back to
  it; the page, its rows of `.env.compose` and its port are gone since `v0.4.1`
  ([#21](https://github.com/BeeverForge/beeverforge-panel/issues/21)).
- **What the stage proves, and what it does not.** CI's `stage` job puts the image in front of a
  real core, a real engine and a worker whose agent is a scripted harness that calls no model, and
  runs `e2e/stage/`: a card reaches the merge gate and is merged from the panel, a parked decision
  is answered, a held job is retried from the top, a paused job is retried at once, a stuck job is
  stopped, a production release is approved with a password, and a floor at rest asks about two
  requests a minute. Its forge and tracker are the core's local ones, on a throwaway repository, and
  no model is called. A pull request does not merge unless it passes
  ([#22](https://github.com/BeeverForge/beeverforge-panel/issues/22)).
- **On the stage, what the agent says is scripted**, the product role's replies and the tech lead's
  included: a few fixed sentences. A real deployment's come from a model.
- **Dictation is proved with a stand-in for the browser's recogniser**
  ([#226](https://github.com/BeeverForge/beeverforge-panel/issues/226)): the browser the tests run in has none. A
  real voice, and a language the browser has to download, were not tried yet. By MDN's data of December 2026 it
  works in Chrome from 139 and Firefox from 160, on a computer; elsewhere the control is off and says why.

## Beside the core's page

The two pages were measured on one live floor, which a simulator played. A script watched each page for
60 s after it settled, the floor and then a line's page, and counted the API requests it made and axe's
serious and critical findings. The simulator and the script are gone
([#21](https://github.com/BeeverForge/beeverforge-panel/issues/21)), so these are the last figures of
their kind.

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
suite's (`e2e/stage/`): it asks the floor, a line's pages, the board and the product room at widths from
320 to 414 px, and holds that the floor fits them without scrolling sideways.

## How fast the product room is

The budgets are [#225](https://github.com/BeeverForge/beeverforge-panel/issues/225)'s, and
`e2e/stage/product-speed.spec.ts` holds them on every pull request. Measured on 29 December 2026 on a
developer's Windows machine, in Chromium, the production build in front of the stage, on a network of 40 ms and
10 Mbit/s each way ([#318](https://github.com/BeeverForge/beeverforge-panel/issues/318)). Three runs in a row, each
figure the middle of five:

| | budget | measured |
|---|---|---|
| a first visit, until the room can be used | 2 s | 840 to 892 ms |
| a return, until the room can be used | 1 s | 680 to 727 ms |
| an action answered: a view, a question in place, the panel's width, the conversations, a long answer, a proposal | 100 ms | 12 to 24 ms |
| a sent message on screen | in the key press's own task | in it, 7 to 9 ms after the key |

The room can be used once a line of the conversation is drawn and the message box takes words. With other test
suites running on the same machine a return took over a second: the figure is the machine's too, and CI's runner is
another machine. There, over 33 runs on 29 and 30 December 2026, the middle return went from 502 to 1037 ms and the
best of the five from 436 to 815, so the check holds the best to the budget.
