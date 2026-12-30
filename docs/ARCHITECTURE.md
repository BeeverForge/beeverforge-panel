# How the panel works

The panel is a client of the core
([BeeverForge/beeverforge-oss](https://github.com/BeeverForge/beeverforge-oss)) and uses its public
front-end API only
([`the-front-end-api.md`](https://github.com/BeeverForge/beeverforge-oss/blob/main/docs/reference/the-front-end-api.md)):
the versioned `/api/v1/` reads, the catalogued actions, the two server-sent-event streams and the
two sockets. The core's ADR-0059 records why it is a repository of its own
([BeeverForge/beeverforge-oss#590](https://github.com/BeeverForge/beeverforge-oss/pull/590)).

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

All four say who they are for by the credential's cookie, which the browser sends with a stream by itself.
None names the credential in its address: an address is written in the log of every hop it passes. There is
one exception, for the floor's socket. Where the core refuses the cookie and takes the same credential in a
header (`cookieRefused` in `src/live/gate.ts`), the next opening names it in the address, and the one after
tries the cookie again. That happens where a sibling host has set a second cookie of the same name over plain
http, and where a proxy that ends TLS does not send `X-Forwarded-Proto`, so the core looks for the cookie's
other name. `scripts/no-credential-in-an-address.test.ts` fails for any other address that names one, and
`src/live/streamCredential.test.tsx` has each case.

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

## A request nobody answers

Every request made through `src/api/http.ts` is given up after a limit, 30 s for most reads and 8 s
for the words and `whoami`. `src/api/limits.ts` lists the routes that get longer, each with its
reason. A read given up is asked again by itself, except where that would ask a tracker for its list twice;
after that the page says it was not answered and offers to ask again. An action is sent once: with no answer the
page says it is not known whether it was done, and reads again what would show it. The streams, the
sockets and a file on its way up or down have no limit.

## The contract

`contract/` holds the core's `openapi.json`, `events.schema.json` and `vocabulary.json` at one
commit of the core, named in `contract/core-ref`; the types in `src/api/generated/` are generated
from the first two, and the stage installs the core at the same commit.
[contract/README.md](../contract/README.md) says how to move to a newer core.
`scripts/contract-routes.test.ts` fails when `src/` calls an address under `/api/` that the contract
does not list.

## The server's words

The line's stations, what each state means, why a job needs a person and with what it is answered,
what a board column is for, how a run ended and the panel's name are the server's. The panel reads
them from `/api/v1/vocabulary` when it opens and keeps no copy, so against a core that does not
serve that route it says the server needs upgrading and draws nothing else. A deployment sets the name with `BEEVERFORGE_PLATFORM_NAME`. `scripts/server-words.test.ts` fails when `src/` spells two
keys of one of the core's lists together, a published sentence, or the default name.

## What a person may do

A control that changes something is offered only to whoever the server says may do it (`/api/v1/may`, read
through `src/api/useMay.ts`). Two guards hold that for the next control too:

- `scripts/may-guard.ts`, in the source, follows every write outwards along every way to it, a key as well as
  a button, and fails for a way that does not ask `useMay` about the action the write runs.
- `e2e/stage/read-only.spec.ts`, in the browser, opens every page of the router as the stage's `viewer`, uses
  every control there, and fails when anything but a read leaves the browser. What only reads is the
  server's to say (`reads: true`), never the method's.

What each leaves out is named in it with the reason, and a name no longer needed fails it: `STAND_INS` and
`OWN_ANSWERS` in the first, `VIEW_ONLY` in the second.

Two reads come before that answer: who this is, and whether the core serves it at all (`/api/v1/version`). Both are
asked as the panel starts (`src/app/firstReads.ts`), because the room's message box takes no words until the answer is there.

A core up to `v0.4.2` leaves three things out of that answer. The panel knows each by what the core answers and
never by its version, does there what it did before, and says it in one place for each: a new line in
`src/features/floor/lineOffer.ts`, the room of a credential for the product area alone in `src/api/roomMay.ts`,
and the row a question of the tech lead's runs in `src/features/line/techLeadMay.ts`.

## A person's voice

A message can be dictated, and no audio leaves the person's computer: a browser's recogniser sends it to the
browser's maker unless it is told not to. `src/ui/speech.ts` is the one file that names a recogniser, and starts
none that cannot be told (`processLocally`) or that did not take it; there is no other way to fall back to.
`scripts/speech-guard.test.ts` fails for a second way to a recogniser or to a microphone. The browser is asked
which languages it has on a press alone, never because a page was opened.

## How a deployment presents itself

`/api/v1/whoami` may also say how to present the deployment. A core up to `v0.4.3` says none of it, and a newer one leaves
out each field that nobody set, but for `logout_ends`, which it says of itself where it has a sign-in page. Without a field
the panel is what it was, which `e2e/stage/deployment-unsaid.spec.ts` holds on every page. **None of them says what a person may do**: that is `useMay`'s alone, and the core answers or refuses an
address or an act as it always did.

- `deployment_name`, `return_to` and `logout_ends` are read in `src/api/deployment.ts`: the name is in the top bar and
  the browser's title, Back opens `return_to` in the same tab where it is an absolute http(s) address
  (`src/ui/safeHref.ts`), and Sign out reads "Close this session" for `this_session`.
- `theme` is applied by `src/app/theme.ts` where nobody chose one in this panel. **Nothing waits for it**: it is kept in
  the browser, apart from that choice, and `public/theme.js` opens the next load in it before the first paint. A
  browser's first visit opens in the default and turns when `whoami` answers, before any page is drawn.
- `language` is what the person reads, and `<html lang>` is what the page's texts are in, so the first is put in the second
  only where the panel has texts in that language: `en-GB` is, `pt-BR` is not, or a screen reader would read English aloud
  as Portuguese. `TEXTS` in `src/app/language.ts` is where a translation adds its own.
- `not_offered` lists the features the deployment leaves out, by the keys of the vocabulary's list of that name, and
  `useOffers` (`src/api/offers.ts`) is the one place that reads it. A page asks it, `offers("preview")`, before it draws or
  reads anything of a feature, beside `useMay` and never in its place. A key the vocabulary does not have is ignored, and
  said once in the browser's console. `scripts/offers.test.ts` fails for a key of the contract that no page asks for, and
  `e2e/stage/not-offered.spec.ts` walks every page of the router with all of them left out, and with none.
- `shell_remedy` in that list says that the people here cannot run a command on the server. The clause of a server's
  sentence that names one then gives way to the sentence `whoami` sends under that name, and the reason stays
  (`src/api/commands.ts`). The server does not mark its commands, so they are known by how it writes them: a program an
  operator runs, in backticks or with an option. `<Said>` does it, `said` of `useOffers` where a sentence is drawn another
  way, and `Refusal` for each refusal. **What people and agents write is left alone**: a card, a decision's question, the
  lines under a note, a review, the text a run failed with, a log and a conversation, the server's own messages in one
  included. What reads a command is loaded only there, before `whoami` is answered (`readyFor`).

## Names the core refuses

The core's guards read `panel.html` while it had that page, and refused names in it: a vendor in a
heading, a chat vendor anywhere, an OpenFactory 0.7 name, the platform's former name, a route that names a vendor.
`scripts/names.ts` holds this repository to the same rules, read from those guards as
`contract/core-ref` has them, so a name the core adds is refused here from the next contract pull.
It reads the source, the scripts, the documents, the image's files, the workflows and
the built files, and leaves out tests, comments and `node_modules`. `ALLOWED` in that file lists
the few names said on purpose, each with its reason.

The panel speaks English, whoever reads it. `scripts/one-language.ts` refuses, in the text of the
panel's screens, the Portuguese words the core's guard refuses in `panel.html`, read from that guard.
