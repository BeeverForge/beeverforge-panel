# A prototype of the product page, for approval (#225)

The product page reworked as a whole, drawn before it is built, as #225 asks. Nothing here is
part of the panel: `src/`, `e2e/` and `docker/` are untouched, and the build does not read this
folder. Once the decisions below are approved, the page is built in `src/features/product/` with
its own tests.

## Open it

- Open `index.html` in a browser. It needs no server and no test bed, and it makes no request.
- **Prototype: screens and states** (bottom left) opens each screen in a known state. The same
  states open from the address: `index.html?s=streaming&theme=light`, with `s` one of `thread`,
  `streaming`, `long`, `you`, `reqs`, `conversations`, `empty`, `loading`, `failed`, `refused`.
- It works. You can send a message and watch the answer stream in, and answer a proposal. You can
  open, close and resize a panel, open a long answer, and accept, drop or delete in place. The
  theme button switches between dark and light.
- `node prototypes/225/shoot.mjs` (after `npm run setup`) takes the screenshots below, runs axe on
  every screen at three widths in both themes, and walks the interactions by keyboard. Add
  `--check` to skip the screenshots.

Every name and sentence is synthetic, in the words the test bed uses: the product `harbour-ledger`,
its product role `Nina`, its requirements and cards from `sim/`. The refusals are the simulator's
own sentences where it has one. The rest are illustrative: in the build, every sentence is the
server's.

## What changes

Today three columns share the screen: conversations, the conversation, and a fixed 400 px side
with five tabs. In the prototype **the conversation is the page**:

- **The conversations** sit on a rail that can be hidden. It is open by default from 1280 px and
  is a drawer below that.
- **The product's five views** (For you, Requirements, Cards, Documents, System) open one at a
  time in a side panel. The panel is **closed until asked for** and resizable from 320 to 720 px,
  by its edge or by the keyboard.
- **What waits for the person** is a count in the conversation's head, and a confirmation is
  **drawn on the message that asked for it**.
- **Answers stream in.** The person can read, scroll and write while one is in progress.
- **There are no browser dialog boxes.** Every question is asked in place.

It extends **The Kanban Post** (DESIGN.md) and starts no second system. The tokens are a copy of
`src/styles/tokens.css` in both themes. It reuses the three button tiers, the ask strip, the Needs
you item, notes, skeletons and the icon set. The few new pieces are listed under the decisions.

| today | proposed |
|---|---|
| ![The product page today, 1440 px, dark](screenshots/today-1440-dark.png) | ![The conversation in focus, 1440 px, dark](screenshots/thread-1440-dark.png) |

## How each item of #225 is answered

| #225 says | the prototype | screens |
|---|---|---|
| Three columns share the screen; the 400 px side packs five tabs, is too tight and cannot be resized | One column in focus. The rail can be hidden (a drawer below 1280 px). The five views share one panel, closed by default and opened one at a time from the conversation's head. It is 440 px by default, can be resized from 320 to 720 px, and its width is remembered | `thread-*`, `you-*`, `reqs-*` |
| The answer arrives whole after three dots | The answer being written shows the server's stage line (*Nina is reading the requirements and the board*), then its words as they come, with a caret. The reader can scroll away, and a *Jump to the newest* pill brings them back. The message box is never disabled | `streaming-*` |
| Long answers have no handling | A long answer is cut at a paragraph or list boundary with **Read the rest of the answer · about 159 more words**. It opens and closes in place, and focus stays on its button | `thread-*`, `long-1024-light` |
| Single line breaks are lost | Replies are drawn as written: paragraphs, single line breaks, bulleted and numbered lists. The person's own text keeps its line breaks. Lines hold about 75 characters, measured at 1440 and 1024 px | `thread-*`, `long-1024-light` |
| The request for a confirmation sits at the bottom of the thread, away from the message that asked | The confirmation is printed on the reply that carries it (`ReplyData.options`). It is a card-stock ask with a red band, and its notch points up at the message. Once answered it keeps the server's sentence: a green band when recorded, grey when not recorded, red when refused. When it is scrolled out of view, a *Nina waits for your answer* pill leads back to it. The same buttons are in For you | `thread-*`, `streaming-*`, `refused-*`, `you-*` |
| Accept, drop and delete use browser dialog boxes | Each asks in place. **Accept** states its consequence. **Drop** asks for the reason in a field, and its button stays disabled until there is one. **Break down** says where the cards land. **Delete** asks in the conversation's own row, with an armed coral button. Escape or Cancel withdraws the question and gives focus back | `reqs-*`, `conversations-*` |
| What matters is not where the person looks | **For you N** sits in the conversation's head, with a coral outline when anything waits. It opens the proposals waiting in any of their conversations, what the role is waiting for from them (an answer, a "did it work?") each with a button to where it is answered, and the requirements to settle. What was recorded stays in the thread, on the message, with a link to the requirement | `you-*`, `streaming-*` |
| Nothing the person does waits for the server | A sent message is drawn in the same task as the key press (measured at 1 to 5 ms), as *sending…* then *received*. A click on a proposal is drawn at once and replaced by the server's sentence. Offline, a message is kept in the thread as *Waits to send* and goes when the conversation is back | `streaming-*`, `failed-*` |
| Designed empty, loading, failed and refused states | **Empty:** a first conversation says what to ask and offers three questions. **Loading:** skeletons shaped like the messages, and the box stays writable. **Failed:** an offline row under the head, an unread note with *Read it again*, and an unread For you. **Refused:** the server's sentence on the refused answer and on an undelivered message, each with a next step | `empty-*`, `loading-*`, `failed-*`, `refused-*` |
| Keyboard use | Everything is reachable by Tab, with a visible focus ring. Enter sends; Shift+Enter starts a new line. Escape closes the nearest menu, question, drawer or panel and gives focus back to what opened it. A panel takes focus on its title when it opens. The panel's edge is a separator: ←/→ resize it by 16 px (Shift by 64), Home and End go to the narrowest and widest, Enter goes back to 440 px | all |
| WCAG 2.2 AA | axe found no violation on 10 screens × 3 widths × 2 themes (60 runs). Status changes are live regions. The thread is a `log`, and the answer being written is `aria-busy` until it is whole. Reduced motion stops the caret, the stage dots and the shimmer. Every target is at least 24 px | all |
| Light and dark themes | Both, from the same role tokens; dark by default | all |
| Phone to wide screen | Drawn at 1440, 1024 and 390 px and checked at 320 px. On a phone the rail and the panels are sheets over the conversation, with a way back | `*-390-*` |

## The screens

24 screenshots: every screen at a desktop width and on a phone, in both themes between them, and
the conversation at all three widths in both themes.

| screen | what it shows | screenshots |
|---|---|---|
| The conversation in focus | The rail and the thread. The long answer is cut, the person's two-line message keeps its break, and the proposal waits on the reply that asked. The panel is closed | [1440 dark](screenshots/thread-1440-dark.png) · [1440 light](screenshots/thread-1440-light.png) · [1024 dark](screenshots/thread-1024-dark.png) · [1024 light](screenshots/thread-1024-light.png) · [390 dark](screenshots/thread-390-dark.png) · [390 light](screenshots/thread-390-light.png) |
| An answer streaming in | At 1440: the proposal answered and recorded on its message, a new question, and the answer coming in while the reader has scrolled up, with a half-written reply in the box. At 390: the stage line before the first words | [1440 dark](screenshots/streaming-1440-dark.png) · [390 light](screenshots/streaming-390-light.png) |
| A long answer, opened | The whole answer: a numbered list, two bulleted lists, the lines leading into them | [1024 light](screenshots/long-1024-light.png) |
| Panel: For you | Beside the conversation. The proposal, with its buttons; what Nina is waiting for, each opening where it is answered; the requirements to settle | [1440 light](screenshots/you-1440-light.png) · [1024 dark](screenshots/you-1024-dark.png) · [390 dark](screenshots/you-390-dark.png) |
| Panel: Requirements | Resized to 560 px. Requirement 4 asks for its reason in place, and the link goes to the requirements page (#224) | [1440 dark](screenshots/reqs-1440-dark.png) · [390 light](screenshots/reqs-390-light.png) |
| Conversations | The drawer, with deletion asked in the conversation's own row | [1024 light](screenshots/conversations-1024-light.png) · [390 dark](screenshots/conversations-390-dark.png) |
| Empty | A new conversation | [1440 dark](screenshots/empty-1440-dark.png) · [390 light](screenshots/empty-390-light.png) |
| Loading | A conversation being read | [1024 light](screenshots/loading-1024-light.png) · [390 dark](screenshots/loading-390-dark.png) |
| Failed | Offline: the conversation and For you unread, and a message waiting to send | [1440 dark](screenshots/failed-1440-dark.png) · [390 light](screenshots/failed-390-light.png) |
| Refused | A refused answer to a proposal, and a message not delivered | [1024 dark](screenshots/refused-1024-dark.png) · [390 light](screenshots/refused-390-light.png) |
| Today, for comparison | The product page on the test bed, as it is | [1440 dark](screenshots/today-1440-dark.png) · [390 light](screenshots/today-390-light.png) |

## Decisions that need a yes

1. **The conversation is the page.** The conversations sit on a rail that can be hidden: open by
   default from 1280 px, a drawer below that, a sheet on a phone. The product's five views share
   one panel. It is closed until asked for and shows one view at a time. It is 440 px by default,
   320 to 720 px by its edge or the arrow keys, and remembered. Three columns are on screen only
   when the person opens the third, and only from 1280 px.
2. **The panel's switch is in the conversation's head.** It holds For you with its count, then
   Requirements, Cards, Documents and System. When the head is narrow the last four keep their
   icons and lose their words; For you keeps its count.
3. **The confirmation is the system's ask strip, printed on the reply that asked.** It is card
   stock with a red band, and its notch points up at the message. It extends the Ask Strip
   (DESIGN.md) to the conversation and keeps the Answer In Place rule: the same buttons, in the
   same order, in For you. Once answered it keeps the server's sentence on a green band (recorded),
   a grey band (not recorded) or a red band (refused).
4. **For you gathers what waits for the person.** It holds three things:
   - the proposals waiting in any of their conversations
   - what the role is waiting for from them, as `product_agenda` lists it today: a decision, an
     answer, a "did it work?", and the cards whose work stopped on them, each opening where it is
     answered
   - the requirements nobody has accepted or dropped

   What the role owes stays on the card it is about, as the core decided (ADR-0055 D11). The panel
   draws only what the server lists. *Needs the core:* a proposal is published only to its own
   conversation today (`staged`), and `product_agenda` lists no proposed or read-from-code
   requirement. If they belong in For you, the core publishes them; the panel does not work them
   out.
5. **Answers stream word by word.** *Needs the core:* the reply frame has `final`, but the core
   sends `final: false` only for a hand-off, so it does not publish partial replies. Without a core
   change, the build shows the stage line (`presence.stage`, published today) in the answer being
   written, then the whole answer when it lands. With it, the words come as they are written. If
   this is approved, a core issue is opened for partial replies.
6. **A long answer is cut** after its first paragraphs and lists, at a block boundary, with the
   number of words left. The proposed threshold is about 120 words, to be tuned on real answers.
7. **Requirements become a page of the line**, beside Product in the top bar: the full-width page
   #224 builds. The Requirements panel keeps a short list of what is valid today, to ask about and
   settle, and links to that page. It does not filter or search; the page does.
8. **A question asked in place stays until it is answered or withdrawn** (Cancel or Escape). It
   does not disarm itself after 4 s, as DESIGN.md's *Confirm inline* says, because these questions
   carry a sentence to read and Drop needs a reason. The 4 s rule stays for a bare armed button.
9. **What is sent offline waits, marked, in the thread** and goes when the conversation is back.
   Today it is refused with a toast. The message box is never disabled, and the history being read
   does not block writing.
10. **DESIGN.md gains:**
    - a reading measure of 57ch, about 75 characters at 14 px
    - the rail (264 px) and the panel (440 px; 320 to 720)
    - the offline row under a head
    - the For you chip, which is the Needs-you chip with a count, as a button
    - five icons on the same grid: sidebar, requirements, system, arrow up, arrow down
    - Link Blue on card stock, `#1d4ed8` (the light theme's link), because `#72b6ff` fails on cream

    The *three panes* sentence in DESIGN.md's Layout section is replaced.

Not decided here, and kept as it is: a card opened in the Cards view, the System view's contents,
how files are attached, the project room's rules, and the top bar apart from the Requirements
link.

## What was checked, and what was not

Checked, with `shoot.mjs` on Chromium (Playwright 1.65):

- **axe-core**, WCAG 2.0/2.1/2.2 A and AA plus best practices: no violation of any impact on 10
  screens × 1440/1024/390 px × dark/light.
- **The walk**, all passing:
  - a sent message is drawn 1 to 5 ms after Enter, before any reply
  - the box takes words, and the thread scrolls, while an answer streams
  - both waiting confirmations are inside the reply that asked
  - a click on a proposal is drawn at once
  - a panel opens by keyboard, takes focus, and Escape gives it back
  - the panel resizes by arrow keys and by dragging its edge
  - Drop asks for its reason in place, and no browser dialog opens anywhere
  - Delete asks in its row, and Escape withdraws the question
  - a long answer opens on request
  - lists and single line breaks are drawn
  - a full line of prose holds 75 characters at 1440 and 1024 px
  - on a phone, a panel and the conversations open as sheets and close again
- **Widths:** 320 px and 640 px (1280 px at 200%) have no horizontal overflow.
- **The design detector** (impeccable) flagged only what DESIGN.md asks for: the card stock's 3 px
  band with square top corners (the Printed Band Rule), the chat bubbles' 12 px corners with a 4 px
  corner at the speaker's side, and the light theme's card edge.

Not checked:

- **A screen reader by hand** (NVDA, VoiceOver). How a streaming answer is announced needs one
  before the build.
- **The speed budgets** of #225: first visit under 2 s, a return under 1 s, an action under 100 ms.
  A static file cannot measure the build. The prototype only shows that nothing it draws waits on
  a reply.
- **Real use:** touch dragging of the panel's edge on a tablet, Firefox and Safari, forced colours,
  right-to-left text.
- **Real answers:** the role's real answers and refusal sentences. These are the simulator's or
  illustrative.

## Files

| file | what it is |
|---|---|
| `index.html` | the page: today's top bar for context, the room, and the prototype's own controls |
| `prototype.css` | the tokens copied from `src/styles/tokens.css`, the base and the page |
| `prototype.js` | the synthetic product, the rendering and the interactions; no request |
| `assets/` | Archivo Variable (latin, width axis) from `@fontsource-variable/archivo` 5.3.0, under the SIL Open Font License (`OFL.txt`) |
| `shoot.mjs` | screenshots, axe and the walk |
| `screenshots/` | the 24 screens and the 2 of today |
