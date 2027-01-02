---
name: BeeverForge Panel
description: The operator's floor as a kanban post, where every live card sits in its station's pigeonhole and the one thing that needs a person turns red.
colors:
  brand-ink: "#1f1f24"
  brand-cream: "#faf9f6"
  brand-gold: "#d4a24c"
  ground: "#151518"
  cabinet: "#1f1f24"
  raised: "#26262c"
  rule: "#2f2f37"
  slot: "#3d3d46"
  rule-strong: "#4a4a53"
  field-edge: "#75747e"
  text: "#faf9f6"
  text-2: "#b6b5af"
  text-3: "#8e8d95"
  text-4: "#84838b"
  card: "#faf9f6"
  card-ink: "#1f1f24"
  card-2: "#4b4942"
  card-3: "#68665e"
  card-ok: "#17713f"
  card-link: "#1d4ed8"
  run: "#d4a24c"
  ok: "#3ddc84"
  ok-ink: "#1f1f24"
  ok-wash: "rgb(61 220 132 / 0.1)"
  alarm: "#f47870"
  alarm-wash: "rgb(244 120 112 / 0.12)"
  plate: "#c2372d"
  plate-text: "#faf9f6"
  plate-2: "#fdeeeb"
  clock: "#8fb4e8"
  link: "#72b6ff"
  idle: "#6b6a72"
  focus: "#72b6ff"
  scrim: "rgb(10 10 12 / 0.62)"
typography:
  display:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.02em"
    fontFeature: "\"tnum\""
  headline:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
    fontFeature: "\"tnum\""
  title:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
    fontFeature: "\"tnum\""
  subtitle:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.38
    letterSpacing: "-0.01em"
    fontFeature: "\"tnum\""
  body:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
    fontFeature: "\"tnum\""
  label:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
    fontFeature: "\"tnum\""
  small:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    fontFeature: "\"tnum\""
  caption:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.3
    fontFeature: "\"tnum\""
  card-title:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.18
    fontFeature: "\"tnum\""
    fontVariation: "\"wdth\" 84"
  card-meta:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: 1.3
    fontFeature: "\"tnum\""
    fontVariation: "\"wdth\" 84"
  mono:
    fontFamily: "ui-monospace, SF Mono, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  r-1: "3px"
  r-2: "5px"
  r-3: "6px"
  overlay: "10px"
  pill: "999px"
spacing:
  cell: "6px"
  stack: "10px"
  inset: "14px"
  gutter-narrow: "12px"
  column-gap: "22px"
  gutter: "24px"
  topbar: "56px"
  line-col: "172px"
  needs-col: "340px"
  page-max: "1280px"
  measure: "57ch"
components:
  button-primary:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    rounded: "{rounded.r-2}"
    padding: "0 11px"
    height: "30px"
  button-primary-hover:
    backgroundColor: "#dad9d7"
  button-plain:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.r-2}"
    padding: "0 11px"
    height: "30px"
  button-plain-hover:
    backgroundColor: "rgb(250 249 246 / 0.08)"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.text-2}"
    typography: "{typography.label}"
    rounded: "{rounded.r-2}"
    padding: "0 11px"
    height: "30px"
  button-quiet-hover:
    textColor: "{colors.text}"
  button-sm:
    padding: "0 9px"
    height: "26px"
  button-on-plate-primary:
    backgroundColor: "{colors.plate-text}"
    textColor: "{colors.plate}"
  button-on-stock-primary:
    backgroundColor: "{colors.card-ink}"
    textColor: "{colors.card}"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.text-2}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "0 11px"
    height: "26px"
  line-tag:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.r-1}"
    padding: "0 9px"
    height: "24px"
  census-tile:
    backgroundColor: "{colors.idle}"
    rounded: "{rounded.r-1}"
    width: "10px"
    height: "18px"
  cabinet:
    backgroundColor: "{colors.cabinet}"
    textColor: "{colors.text}"
    rounded: "{rounded.r-3}"
  kanban-card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-ink}"
    typography: "{typography.card-title}"
    rounded: "0 0 3px 3px"
    padding: "7px 8px 8px"
  plate:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.plate-text}"
    typography: "{typography.title}"
    rounded: "{rounded.r-1}"
    padding: "10px 14px 12px"
  ask-strip:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-ink}"
    typography: "{typography.card-title}"
    rounded: "0 0 3px 3px"
    padding: "5px 8px 5px 12px"
    height: "44px"
  board-card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-ink}"
    typography: "{typography.card-title}"
    rounded: "0 0 3px 3px"
    padding: "8px 10px 9px"
  station-tick:
    backgroundColor: "{colors.ok}"
    textColor: "{colors.ok-ink}"
    rounded: "{rounded.pill}"
    size: "18px"
  needs-item:
    backgroundColor: "{colors.cabinet}"
    textColor: "{colors.text}"
    rounded: "{rounded.r-3}"
    padding: "12px 14px 14px"
  input:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.r-2}"
    padding: "8px 10px"
  switch:
    backgroundColor: "{colors.raised}"
    rounded: "{rounded.pill}"
    width: "32px"
    height: "18px"
  switch-checked:
    backgroundColor: "{colors.text}"
  nav-item:
    textColor: "{colors.text-2}"
    rounded: "{rounded.r-3}"
    padding: "7px 10px"
  nav-item-active:
    backgroundColor: "rgb(250 249 246 / 0.09)"
    textColor: "{colors.text}"
  tab-selected:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    rounded: "{rounded.pill}"
    padding: "6px 12px"
  rail:
    backgroundColor: "{colors.ground}"
    width: "264px"
  panel:
    backgroundColor: "{colors.ground}"
    width: "440px"
    minWidth: "320px"
    maxWidth: "720px"
  dialog:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.overlay}"
    width: "460px"
  toast:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.r-3}"
    padding: "12px 12px 12px 14px"
    width: "380px"
---

# Design System: BeeverForge Panel

## Overview

**Creative North Star: "The Kanban Post"**

The floor is a kanban post: one ink cabinet ruled into pigeonholes, one row per production line, one slot per station, and every live card sitting as a sleeved kanban in the slot where it is. Cards are cream card stock with black print, set narrow like a printed withdrawal kanban, and each carries a printed top band that says what it is doing. A card that is moving wears a gold band. When a card needs a person it stays in its slot and its ask opens beneath the stations: the oldest ask turns over to the one red reversed plate on screen, with the answer buttons on it, and every other ask is a single strip on the card's own stock.

The room is a dense, quiet control room kept open all day on a second screen. The interface says nothing while the factory moves and is unmistakable when it asks. Fields are flat and committed: ink on a darker ground, hairline rules for structure, cream only where there is a card, colour only where it carries a state. The world is dark by default with a light twin that keeps every rule. The chosen form is the Toyota withdrawal kanban and the heijunka levelling box; the refused category default is the status table with pills plus a separate inbox that sends the operator elsewhere to answer.

Confirmed rejections: gradients, glows and grain; a second reversed plate; decorative colour; type or icons loaded from another host.

**Key Characteristics:**
- One ink cabinet field ruled by hairlines into station pigeonholes; passed stations show a green tick and their time, empty slots are faint outlines, an idle line is one dashed slot across.
- Cream card stock with black print, set at 84% width, with a printed top band and square top corners.
- Gold only for a card that is moving; one red reversed plate per screen, for the oldest ask.
- Flat committed fields; shadows only for what has left the field.
- Archivo Variable throughout, bundled, with tabular numerals and times right-aligned against the slot edge.

## Colors

A near-neutral ink and cream kit with four state colours that each mean one thing; nothing on the floor is coloured for decoration.

### Primary
- **Kanban Gold** (#d4a24c): a card that is moving, and nothing else. The running card's 5px band and its blinking foot dot, the running line's state word, the census's "working" tiles, the line page's current station band and mark, the band on board cards in In progress and In review. It is the brand gold, so it is spent only on motion.

### Secondary
- **Reversed-Plate Red** (#c2372d): the one red plate for the oldest ask, the 3px band and bold kind word on every other ask strip, the held card's band and dot, the held pip, the line page's held station. Also every red mark printed on cream stock (a failed gate, a review warning on a strip), because it holds AA on cream.
- **Plate Blush** (#fdeeeb): secondary text on the plate (held-at, waited-for, the review verdict).
- **Signal Coral** (#f47870): red on ink. The floor sentence's "Needs you" word, warn and error state words, stale freshness, failed-run notes, the armed confirm button off the plate, error toasts and diff deletions. Never on cream. It is read as text on its own Alarm wash too, so it holds 4.5:1 there over the raised surface (4.61:1); #f0625a, the first coral, fell to 4.42:1 over the cabinet.

### Tertiary
- **Tick Green** (#3ddc84): passed. The 18px station tick (with Black Print check), passed pips, the "deployed" and "live" dots, diff additions, the Done column band.
- **Printed Green** (#17713f): green printed on cream stock (passed gates on a card).
- **Pause Blue** (#8fb4e8): paused or waiting on the clock. A card paused on a usage limit takes a blue band and a still blue dot; clock-level state words.
- **Link Blue** (#72b6ff): links and the focus ring (the focus token shares this value). It is made for ink and fails on cream, so a link printed on card stock is #1d4ed8 (the `card-link` token), the light theme's own link.

### Neutral
- **Night Floor** (#151518): the room behind everything; the top bar; inputs and log feeds sit back on it.
- **Cabinet Ink** (#1f1f24): the cabinet, panels, Needs you items, board columns, requirement cards.
- **Raised Ink** (#26262c): overlays (dialogs, drawers, palette, toasts), chat messages, switch track.
- **Hairline** (#2f2f37), **Slot Edge** (#3d3d46), **Strong Rule** (#4a4a53): cabinet dividers and container borders; empty-slot and dashed idle outlines; button and overlay borders.
- **Field Edge** (#75747e): the edge of a text field, a select, a segment and the switch. It holds 3:1 on Night Floor, Cabinet Ink and Raised Ink, because the edge is what says a field is there; a button's outline does not need to, its label says it.
- **Cream Print** (#faf9f6), **Warm Grey** (#b6b5af), **Muted Pewter** (#8e8d95), **Faint Pewter** (#84838b): text on ink, from primary to the faintest legible (log times, n/a dashes).
- **Card Stock** (#faf9f6), **Black Print** (#1f1f24), **Stock Grey** (#4b4942), **Stock Faint** (#68665e): the card's paper and its print, from title to card number and cost.
- **Idle Pewter** (#6b6a72): the dot for idle or stopped.
- **Brand Ink / Cream / Gold** (#1f1f24 / #faf9f6 / #d4a24c): the brand kit. Unlike the role tokens they do not change in the light theme; the beaver mark (cream strokes, gold tail, ink badge) and the armed answer on the plate use them.

**Light twin.** `:root[data-theme="light"]` in `src/styles/tokens.css` redefines every role token: the ground and cabinet turn to pale stone, card stock goes pure white, gold deepens to a burnt ochre and the reds and greens darken so each keeps AA on its new field. Components use role tokens only, so they need no light-theme code. The product owner chose dark as the default. The switch in the top bar is a person's own choice and wins for good; without one the panel takes the theme the server says they chose where they sign in (#366). `prefers-color-scheme` picks the theme only for a person whose theme there is the system's.

### Named Rules
**The Gold Means Moving Rule.** Gold marks a card that is moving and nothing else. State words for other states, switches, selected segments, armed confirmations, warnings, highlights and charts are never gold; the checked switch is the text colour (cream on dark, ink on light).

**The One Reversed Plate Rule.** Exactly one red reversed plate is on screen: the oldest ask. Every other ask is a single strip on cream stock with a 3px red band. Ink containers are never reversed.

**The Plate Red On Stock Rule.** Red text or marks on cream stock use Reversed-Plate Red; Signal Coral is for ink only, because it fails contrast on cream.

## Typography

**Display Font:** Archivo Variable (bundled through Fontsource with the width axis; fallbacks Archivo, ui-sans-serif, system-ui)
**Body Font:** Archivo Variable
**Label/Mono Font:** Archivo Variable for labels; the ui-monospace stack only for code, commands and diffs

**Character:** One sturdy grotesque does all the work. The interface sets it at normal width; card stock sets the same family narrow, at 84% on the width axis, so a card reads as printed matter without a second typeface. Numerals are tabular everywhere, so ticking times and costs never shift.

### Hierarchy
- **Display** (600, 24px, 1.2, -0.02em): the floor sentence, balanced across lines and held to two (three on a phone) with a Show all link under it, since a held card's note can be the whole of it; page titles (Board, a line's name, Costs) use the same size at 700. Drops to 18px under 700px.
- **Headline** (600, 18px, 1.25, -0.01em): the live station's card title on the line page, the idle line's state word (700), section figures.
- **Title** (600, 15px, 1.3, -0.01em): section heads (Needs you, Recently finished, Runs, Tech lead), dialog titles, the brand name (700), and the plate's question.
- **Subtitle** (600, 14px, -0.01em): line names in the cabinet; the Needs you question uses 14px at 400 with 1.38 leading.
- **Body** (400, 13px, 1.4): the interface default. Notes and explanations open to 1.45–1.5; long sentences cap between 62ch (the plate question) and 90ch (the floor detail).
- **Label** (600, 12px): buttons, state words, chip counts, field labels.
- **Small** (400, 12px): times, freshness, the census's counts, secondary meta.
- **Caption** (600, 11px, 1.3): definition labels (Running for, Spent), table headers, the card number; sentence case.
- **Card title** (600, 13px, 1.18, width 84%): kanban and board card titles; clamped to three lines, two when held.
- **Card meta** (400, 11px, 1.3, width 84%): the card's top line (number, cost) and its one detail line.

### Named Rules
**The Narrow Stock Rule.** Card stock (the kanban card, the ask strip, the board card) is set at 84% width; everything printed on ink stays at normal width. Width is the only difference; never add a second family.

**The Tabular Clock Rule.** Tabular numerals everywhere. A card's time at this station and its run time sit right-aligned in the card's foot, against the slot edge; a slot too narrow for both keeps the station's time.

## Layout

A fixed shell, then a two-column floor. The top bar is 56px, sticky, on Night Floor with a hairline beneath, and there is only one. Outside a line it holds the mark and name, then on the right the live-link pill, Sign out, the theme button and a 280px Find field with its shortcut: no page links, because the floor is the list of lines. Where the server says them (#365), a Back link with a left arrow stands first, before the mark, and the deployment's name after the panel's own, behind a hairline, in 13px Warm Grey: cut at 32 characters, with the whole of it in its title. Inside a line the same bar holds the mark with “Floor” beside it (the way back, named; not for a product credential, which has no floor), or the deployment's name in the place of that word, cut at 16 characters, the line picker, and the line's pages (Line, Board, Logs, Costs, Room, Requirements), then what the person is on this line, as a chip (see Chips), and the same right-hand side with a 200px Find, 130px below 1600px so the line's name shows whole and the person's role and name keep their room. Under it, on the floor, the floor's verdict (18px top, 24px sides) carries the server's sentence at display size (68ch) with its command, the poller's facts and the pickup action beneath it; the census strip; and freshness pushed to the right. Below them, across the full width, come the factory's own demoted causes in full and then, under a hairline, the lines that the line-bound causes name (see The Floor's Verdict).

The floor grid is the cabinet in a flexible column and a 340px Needs you column, 22px apart, inside a 24px page gutter. The cabinet's grid is a 172px line column plus eight equal station columns. A row holding a card is at least 148px tall, an idle row 64px, the head 34px; every pigeonhole pads its content by 6px. A held line adds a second grid row under its stations for the plate or strip. A line building more than one card at once gives each card a row of its own, the one that started first on top: the line's label is on that first row, and each row after it says only which card it carries and where, with no rule across the line column, so the line reads as one under its name. The rows, and what is under them, are laid out once, when the projects, the jobs, the asks and the verdict have been read (or after a second), so nothing moves under a pointer as the floor opens. Recently finished runs list below the cabinet as ruled rows, number, title, when, state and a right-aligned cost.

The line page reuses the same flexible-plus-340px grid: the live station panel and runs on the left, Tech lead and How this line runs on the right. Where the line builds more than one card, the live panel lists them first, one ruled row each (number, title, what it is doing or asks), the one drawn below marked; and the header says beside the pickup switch how many run of as many as the lane holds, in the server's numbers. The board scrolls horizontally through columns at least 178px wide with 10px gaps. A mouse picks a card up as it moves; a finger that moves at once is scrolling, and picks a card up only after holding it for a quarter of a second.

The product room is one conversation in focus, filling the screen under the top bar. Its conversations sit on a 264px rail to the left, which the person can hide, and which stays hidden once hidden. The product's five views (For you, Requirements, Cards, Documents, System) share one panel to the right: closed until asked for, one view at a time, 440px wide by default and resized by its edge from 320 to 720px, never leaving the conversation less than 420px. The width, and the view left open, are kept for the next visit. The conversation itself runs down one lane in the middle, 150px wider than its reading measure, and the message box is as wide as the lane: an answer and the question it answers are never a screen apart. Three columns are on screen only when the person opens the third, and only from 1280px. A product's requirements also have a page of their own, at full width, beside the room in the top bar.

**Layout: the reading measure.** A line of a conversation stops at 57ch (the `measure` token), about 75 characters at 14px, whatever the width of the screen; a bubble is that and its padding, and narrower on a phone. Replies keep their paragraphs, their single line breaks and their lists, and a person's own text keeps its line breaks.

**Layout: page width.** A page that is read stops widening at 1280px (the `page-max` token) and is centred under the top bar, so a line of text or a table row never runs the length of a wide monitor: a line's page, Logs and Costs. The top bar itself spans the screen. Four surfaces fill the screen instead. The floor does, because the cabinet needs the width to show its stations (a row per line, a column per station), and its verdict keeps the measure its own text already has; the board does, because its columns scroll sideways and a wider screen is meant to show more of them; the product room, which is one conversation in focus; and a product's requirements page, which is at full width beside it.

The rhythm is literal pixels on a 2px grid: 6 inside pigeonholes, 10 between list items and board columns, 12–14 inside containers, 22 between the main columns, 24 for the page gutter. Density is high on purpose: 13px body, 30px buttons, one screen for the whole factory.

Responsive changes:
- **1600px, where the deployment has a name or a way back:** below it a line's bar has no room for the person's as well, so who is signed in, the theme and signing out are under More; Back and the name stay. The floor's bar does the same below 900px.
- **1280px:** below it the product room's rail is a drawer over the conversation, opened from the conversation's head, with a scrim; the panel still sits beside the conversation.
- **1180px:** floor and line grids stack to one column; Needs you moves above the cabinet. The floor's census strip moves under the sentence, freshness stays at the right. A line's bar leaves the deployment's name to More, which says it ("On Acme staging") at every width.
- **1100px:** the top bar's Find text becomes screen-reader-only; its icon remains. A line's bar moves the theme and Sign out under More, with The floor, each by name, and drops the word beside the mark; a line's pages keep their names; from 1359px down to 900px they drop their icons, so the six fit beside the line's name and the person's role.
- **1300px of cabinet:** below it the cabinet folds to one strip per line, one per card where a line builds several. The fold follows the cabinet's own width and not the window's, because Needs you takes 340px of a wide one: below 1300px a station's slot falls under about 140px, too narrow to read a title beside its station (#31). With Needs you beside it, that is a window under about 1710px, so a laptop shows the strips and a wide monitor the station columns. The station head hides, empty and passed cells hide, the line's stations show as a row of pips, 16px wide or more and 6px high (green passed, gold here, red held, outlined ahead), each finished one with the time it took under it, the plate or strip runs full width without its notch, and a held card's own slot hides because the pips already say where it is.
- **900px:** a line's bar lists its pages under the current page's name and shrinks the live pill to its dot while the page is live, or for the first two seconds of connecting; anything else says so in words on a row of its own.
- **760px:** line pages go single column; the station strip scrolls, and opens on the station the card is at. In the product room the rail and the panel become sheets over the conversation, each with a way back, and the conversation keeps its draft behind them. What a view's sheet sends to the conversation (an Ask, a report of the board) closes the sheet, so it is seen. A view left open is not opened again on a phone, where it would cover the conversation.
- **700px:** the top bar compacts to a 12px gutter, the brand name hides (the deployment's own takes its room on the floor, and Back goes under More) and Find becomes a 36px icon button; on the floor, where there is signing out to name, it moves under More with the theme; board columns snap at 82vw. Usable from 320px.
- **420px:** a line's bar hides the live dot while the page is live, and its chevron, so the line's name keeps its room; the button that lists its pages shows the current one by its word, except Requirements, the longest, which its icon stands for (its word stays the button's name). At 360px the picker drops its dot too.

## Elevation & Depth

The world is flat. Depth comes from the ink ladder (Night Floor behind, Cabinet Ink for fields, Raised Ink for overlays) and from hairline rules, not from shadows. Card stock carries only a one-pixel printed edge under it, the thickness of the card, not a lift. A real shadow appears only when something has left the field: the red plate turned over above its row, an overlay above the page, a board card being dragged, a pill floating over a log's feed or the product conversation (to the newest line, or back to an ask). When the plate holds focus the rest of the cabinet steps back (other rows to 35% saturation, their card stock to 80% brightness, their text at full strength so it can still be read and answered) instead of the plate gaining a glow.

### Shadow Vocabulary
- **Card edge** (`box-shadow: 0 1px 0 rgb(0 0 0 / 0.25)`): under kanban cards and ask strips; the paper's edge.
- **Lift** (`box-shadow: 0 14px 30px -12px rgb(0 0 0 / 0.7), 0 4px 10px -4px rgb(0 0 0 / 0.5)`): the red plate at rest, the floating jump pills.
- **Pop** (`box-shadow: 0 24px 60px -18px rgb(0 0 0 / 0.75), 0 8px 18px -8px rgb(0 0 0 / 0.5)`): dialogs, drawers, the command palette, toasts, a dragged board card, and the plate while it holds focus (with a 2px cream ring at 40%).

The light theme softens Lift and Pop to ink at 18–32% (`--shadow-lift`, `--shadow-pop` in tokens.css).

### Named Rules
**The Flat Field Rule.** No gradients except the loading shimmer, no glows, no grain, no texture. Fields are single committed colours.

**The Lifted Only Rule.** A shadow means something has left the field: the plate, an overlay, a dragged card. Resting containers and resting cards never cast one.

## Shapes

Corners are tight and functional. Slots, card stock and the plate use a 3px corner; buttons, inputs and small controls 5px; the cabinet, panels, Needs you items, nav items and toasts 6px; dialogs and the palette 10px. Chips, tabs, the switch and pips round fully. Chat bubbles alone take a 12px corner with a 4px corner at the speaker's side.

The recurring silhouette is the printed card: cream stock with a solid band across its top edge, square at the top and rounded 3px at the bottom, so the band reads as print on the card rather than a border. The plate and the ask strip carry a 14×8px triangular notch on their top edge pointing up at the station slot the card is held in, or, in the product conversation, at the reply that asked. Borders are one-pixel hairlines; solid means something is there, dashed means a slot with nothing in it.

### Named Rules
**The Printed Band Rule.** A printed top band belongs to cream card stock only: the kanban card 5px, the line page's current station 4px, the board card and the ask strip 3px. Its top corners are square (radius 0 0 r r). Ink containers (board columns, panels, Needs you items, requirement cards) carry no band.

**The Dashed Means Empty Rule.** A dashed edge marks an empty slot: an idle line, an empty board column, an honest empty note. Anything real, including an unread error, gets a solid edge.

## Components

### Buttons
Compact, typographic and colourless: the decision is filled in the text colour, everything else is an outline or bare text.
- **Shape:** gently squared (5px), 30px tall, 11px side padding; small size 26px with 9px padding; icon-only 32px square. 12px semibold label, 14px icon at a 6px gap. Under a finger (`pointer: coarse`) all three are 44px tall, and a link or a switch set in a row takes at least 32px, over the blank around it and never over another control.
- **Primary (decides):** filled in the text colour with ground-coloured text (cream fill on dark, ink fill on light).
- **Plain (redirects):** transparent with a Strong Rule outline and text-coloured label.
- **Quiet (ends or dismisses):** no border, Warm Grey label that brightens to the text colour on hover.
- **Hover / Focus:** a text-colour wash at 8% and a brighter border; primary softens to 86% toward the ground; pressing nudges the button down 1px; transitions run 140ms on the out-expo curve. Focus is a 2px Link Blue ring offset 2px. Busy swaps the icon for a 12px spinner and disables the button; disabled fades to 45%.
- **Not this person's to use:** a control the server would refuse them is not drawn. One whose absence would mislead stays, because it also says a state (a pickup switch): faded to 45% beside its word at full strength, still in the tab order, doing nothing, and saying why in the server's sentence, a 12px Raised Ink note with a Strong Rule border, up to 320px wide, that opens beside it on focus, under a pointer and on a press. While the server has not answered it is not faded and turns nothing yet.
- **On the plate:** outlines in cream at 70%, primary filled cream with plate-red text, quiet underlined. **On card stock:** outlines in Black Print at 35%, primary filled Black Print with cream text, quiet in Stock Grey.
- **Confirm inline:** an ending action asks once more in place, never in a modal. On ink the armed button turns to a Signal Coral outline; on the plate it fills Brand Ink. It disarms itself after 4s. Armed is never gold. An action whose yes needs a sentence read or a reason given (the product room's accept, drop, break down, delete, file and discard) asks in the thing's own row instead: what follows from the yes, the fields it needs, the yes and a way out. That question does not disarm: it stays until it is answered or withdrawn, and Cancel or Escape gives the focus back to the control that asked. A refusal leaves it open with what was typed. The browser's own `confirm`, `prompt` and `alert` are never used, and the lint refuses them.

### Chips
- **Style:** pill outline in Hairline, 26px tall, 12px Warm Grey text with the count in semibold Cream Print and a 7px state dot leading.
- **State:** the Needs you count chip takes a coral-tinted outline when anything is waiting. Board labels on cream stock are pill tints of Black Print at 8%.
- **For you:** the Needs you chip made a button, in the product room's head: a dot (coral while anything waits, idle otherwise), the words and the count, with the coral-tinted outline while anything waits. When what waits could not be read it shows an alert icon and no count, and says so to a screen reader; it never shows 0 for an unread list.
- **Your role (a line's bar):** the plain chip with the roles the server says the person holds on the line, in its own names (“Viewer”, “Approver · Operator”). It is no control, and nothing on the page explains or repeats it. Where the bar is full, one role still shows whole; several are cut, and the title has them all; up to 700px the chip has a row of its own under the line's name. It is not drawn while the role is unknown.

### Cards / Containers
- **Corner Style:** 6px for ink containers; 3px, square-topped, for card stock.
- **Background:** Cabinet Ink with a Hairline border for the cabinet, panels, board columns and Needs you items; Card Stock for anything that is a card.
- **Shadow Strategy:** none at rest (see Elevation & Depth).
- **Border:** one-pixel Hairline; dashed Slot Edge for empty.
- **Internal Padding:** 12–14px for panels and items, 7–10px for card stock.

### Inputs / Fields
- **Style:** Night Floor fill (sitting back from the panel), one-pixel Field Edge border, 5px corner, 8×10px padding, 13px text. Labels sit above at 12px semibold Warm Grey. Search and filter fields use Cabinet Ink with the same border. A chosen segment takes a text-coloured border over the 9% wash.
- **Focus:** the border gives way to a 2px Link Blue outline.
- **Error / Disabled:** refusals print as the server's sentence beneath; disabled controls fade. A box this person may not send from fades too, and stays in the tab order, read only, with what was typed in it and the reason beneath.

### Navigation
- **Line pages (in the top bar):** 13px medium Warm Grey with a 15px icon, 7×10px padding, 6px corner; hover brightens to the text colour on a 6% wash; the current page holds a 9% wash. Room and Requirements show unless the line is known to have no product role; Room is the product owner's room, never called "Product", which is the thing being built (#367); the requirements' address lies under the product's, and only the page on screen is marked.
- **Line picker:** a 32px outlined button naming the line (14px semibold, ellipsis at 240px) with the dot of the server's verdict. It drops a 340px Raised Ink panel: a Find a line field over 36px rows, each with its dot, name, the server's short word in its level's colour, and a check on the current one. The selected row is a 6% wash, which keeps the coral word at 4.5:1. Choosing keeps the page; a line without a product role opens on its own page. With no other line to choose, the name stands alone, with no control.
- **Tabs:** bare pills in Warm Grey; the selected tab fills in the text colour with ground-coloured text.
- **The panel's switch (product room):** at the right of the conversation's head. For you first (see Chips), then Requirements, Cards, Documents and System, each a 32px button with its 16px icon and its 13px medium word in Warm Grey; the pressed one holds the 9% wash, and pressing it again closes the panel. Where the conversation is narrower than 820px the four keep their icons and lose their words, which stay their names; For you keeps its count.
- **Command palette:** a 620px Raised Ink box at 14vh, 50px input row, 36px items whose selection is a 9% text wash.

### The Cabinet (signature)
One Cabinet Ink field with a 6px corner and a Hairline border, ruled into a grid: a 172px line column and eight station columns divided by hairlines. Its head row names the stations in 11px semibold capitals, tracked 0.06em, in Muted Pewter. These are the pigeonhole column headers, the only uppercase text in the system, and they belong to the cabinet alone. Each line's label cell holds the line name (14px semibold link), its state word (12px semibold; gold only while running, coral for warn and error, Pause Blue for clock, Warm Grey otherwise), where its card is, and the pickup switch at the foot. A passed station shows the 18px Tick Green circle top-left and its duration bottom-right; an empty station is a faint Slot Edge outline at 55%; a station a single-agent line skips shows an em dash; an idle line is one dashed slot across all eight columns with the server's clause in it.

### The Floor's Verdict
The factory's one answer, above the cabinet: the server's sentence, the command that fixes it, the census, freshness and what else is true. The sentence is held to two lines (three under 700px); "Show all" (12px semibold Warm Grey, underlined, `aria-expanded`) gives the rest, and a new sentence starts held again. Held is a look: the heading carries the whole sentence for a screen reader. Where the people of a deployment cannot run a command, its own sentence stands where the command would, in words and never as code (#364). It speaks for the factory only. **A demoted cause the server ties to a line (one with a `project`) is not written again here**, because that line's row in the cabinet and the Needs you column already say it.
- **Factory causes** (no `project`: the poller, the engine, the builds, the budget, the slots) are listed in full under the sentence, each with its dot, "Also —", the server's clause and its command written once. The server's "and N more" counts causes of every kind, so it is said last, under all of the bar, and never as part of this list.
- **Line tags:** under a Hairline, "Also on their lines" in 12px Muted Pewter, then one group per server word ("Stopped", "Needs you", "Waiting on a clock") with its dot and the word in its level's colour, then each line as a 24px tag (the Working group, a card that is moving, takes Kanban Gold, told from the server's `running` cause and not from its word): a 3px slot corner, Strong Rule outline, 12px semibold Cream Print, hover 8% wash. A tag is a link to the line; it carries the server's clause(s) as its tooltip and in screen-reader text. A line two causes name under one word is one tag.
- **Census strip:** one tile per line, 10×18px with the 3px slot corner and a 2px gap, grouped by state in the order working, need you, waiting, armed, stopped, unknown, with the count in words under each group ("7 stopped", 12px, the number semibold in Cream Print). Filled means something is on the line: gold working, coral need you, Pause Blue waiting; Idle Pewter armed. Stopped is an alarm outline (1.5px inset), unknown a Muted Pewter outline, and a state with no line is one dashed Slot Edge slot. Working and need you are always shown, the others only when they have a line. The tiles are aria-hidden; the counts are what is read. Tiles narrow to 7, 4 and 2px past 16, 32 and 64 lines.

### The Kanban Card (signature)
Cream stock with a 5px Kanban Gold band, sitting in the slot of the station it is at, set at 84% width. Top line: the card number (11px bold Stock Grey, a link) left, the cost right. Then the title (13px semibold, three lines), then one detail line: the newest log line, or, while validating, the gates passing in Printed Green with failures in plate red. The foot right-aligns the time at this station in semibold and the run's time after a slash in Stock Faint, with a 6px gold dot on the left that blinks every 1.6s while it works. Paused on a usage limit: band and dot turn Pause Blue and stop. Held: band and dot turn plate red, and the title clamps to two lines. When the server says it moved, the card travels to the next pigeonhole as one shared-layout spring (stiffness 420, damping 38).

### The Red Reversed Plate (signature)
The oldest ask's answer surface. It opens beneath the stations in its line's own row, spanning the eight station columns, so every tick and the held card stay in view; a 14×8px notch on its top edge points at the held card's slot. Reversed-Plate Red with cream text, 3px corner, 10×14px padding, Lift shadow. Top line at 12px: the kind of ask in bold, the card number and title, then held-at and waited-for in Plate Blush on the right. Then the question at title size (15px semibold, 62ch), the review verdict if any, and the answer row. It arrives by turning over from 70° on a spring. While it holds focus the rest of the cabinet steps back.

### The Ask Strip (signature)
Every ask that is not the oldest. One line, 44px high until something stands under it, on cream stock with a 3px plate-red band, the same notch, the card-edge shadow, set narrow. The kind of ask in bold plate red, the question (or the review's warning, in plate red) cut to one line, the wait in Stock Faint, then the answers in stock-coloured buttons. A question too long for one line has *Read all of it* under it, which opens the whole of it in place and makes the strip taller; *Show one line* folds it again. A reason that the server itself cut says so under the question, here as on the plate and in Needs you, with *Read the rest in the run's details*, which opens the drawer on the whole of it. At a merge gate, what the review found and what became of the last answer stand under the question too. In a folded cabinet it carries the card's title and wraps, the answers on a line of their own.

**In the product conversation** the same strip is printed on the reply that asked, as wide as the reply, its notch pointing up at it:
- **Waiting:** a plate-red band; "Waiting for your answer" in bold plate red over what the server says beside it, or the title of what would be written down, in Stock Faint; then the two buttons in the server's words, the yes first and filled, the no outlined. The buttons wrap under the words where there is no room beside them.
- **Answered:** at once "Your answer: Confirm and record" and "sending…"; then the server's sentence, with a mark, over "Your answer: Confirm and record · 2m ago". The band is Printed Green for recorded, Stock Faint for not recorded and plate red for refused, which also says "Refused" in bold plate red. An answer nobody could confirm keeps the red band and says "Not confirmed". After a refusal the buttons stay for as long as the server says the proposal waits.
- **Out of view:** while a waiting strip is scrolled away, a pill ("Nina waits for your answer", with a coral dot, a coral-tinted outline and an arrow to where it is) stands 12px under the thread's top. It leads to the strip and puts the focus on it, never on its yes.
- **Not this person's to answer:** the strip says "Waiting for an answer", with what is asked and no buttons, and no pill leads back to it.
- **On no reply:** after a reload the server does not always say which reply asked. The strip is then under the last line, without a notch, and points at nothing.
- **In For you:** the same strip, without a notch, on the item of each proposal that waits, whichever conversation asked. The two are one ask: an answer given in either is drawn in both, from "sending…" on.

### Station Marks
One mark per station state at every size. In the cabinet: green tick, faint slot, the card itself. In small: 6px pips, a passed one with its time under it. On the line page, eight equal station cells: passed cells show the tick on a Hairline outline, the current station is cream stock with a 4px gold band and a gold mark that beats, a held station fills plate red with a cream ring mark, stations ahead fade to 55%. Only the card's own station has a running time; a passed one whose end the log does not say has none.

### Needs You Item
A Cabinet Ink item, no band, 6px corner, 12×14px padding: a coral dot, the line and card number, the kind of ask in Muted Pewter, the wait right-aligned; the card title in Warm Grey; the question at 14px; the review line (coral when it warns); then the same answer buttons as the plate, 8px below.

### The Run's Details
A drawer over the page, never instead of it: the facts, why the run is where it is, the review, the gates, the CI checks, the links, the log.
- **Why it failed:** the whole text a job failed with, under a few words of what became of it, in 12px mono on Night Floor with a Hairline border and a 5px corner. Its lines are kept and long ones wrap; it has no scroll of its own, no fold and no copy of its beginning above it. Where the server kept only the end, a line in Muted Pewter says so. Opened from a cut reason, the drawer puts the focus on this heading.
- **A check:** its dot, its name and its state in words, then why it failed, as the forge's own words between quotation marks, always as text. A check with no reason says which kind of none it is. One that never started says "did not start" with the idle dot, never coral, because nothing about the change was looked at; a required one adds that the merge still needs it.

### The Rail and the Panel (product room)
Two ink columns beside the conversation, on Night Floor with a Hairline toward it, each under a 52px head that names it at title size.
- **The rail:** the conversations, 264px: New conversation, then *Shared with the project* (the project room, with its last line and when it was said) and *Only you* (*Yours* until the server has said that this browser has conversations of its own), each an 11px semibold Muted Pewter heading over 6px-cornered rows (title at 13px semibold, last line and time at 12px). The open one holds the 9% wash. Its head's sidebar button hides it; the same button, at the start of the conversation's head, shows it again. Below 1280px it is a drawer over the conversation, min(320px, 88vw), on Raised Ink with a Strong Rule edge and the Pop shadow over the scrim; on a phone, the whole screen. Picking a conversation closes the drawer and puts the focus in the message box.
- **A conversation just started:** the first of the person's own rows, "New conversation" over "say something to start it", with no rename or delete. It gives way to the server's row once something was said in it, and goes when the person opens another with nothing typed. Left with a draft it stays, over "Draft:" and the draft's first words, until the draft is sent or cleared; with a message that waits as well, over "A message and a draft wait: open it to send them". A draft is the text alone, held in memory: files attached and not sent go when the person leaves the conversation, any conversation, and a reload loses both.
- **Who reads a conversation:** said in the head (*Private* or *Shared*), and in the note at the foot of the rail, only as the server said it with the conversation it opened, and not at all until then. Never worked out from what was asked for: a browser that keeps no cookies asks for its own conversation and is given the project room.
- **A browser with no conversation of its own:** New conversation is disabled, with the reason and what to do under it in 12px Warm Grey, and the first conversation's row says that it opens the project room.
- **By who may:** New conversation, Rename, Delete, Ask, what a requirement's status allows and a file's two buttons are each drawn once the server has said that this person may do it, and a question already open closes when it says no. One whose own act was refused stays open instead, off, with what was typed in it and the server's sentence, until the person closes it. The message box stays for whoever may not write: in its place and in the tab order, with what was typed in it, faded, and the server's sentence in 12px Warm Grey under it where the hint would be; the clip is not drawn and Send is off. While the server is asked it takes nothing and is not faded. A file dropped or pasted there is refused as any other is, on its own chip, in the server's words.
- **Dictate:** a quiet 32px icon button with the microphone, after the clip in the product's message box and before Send in the tech lead's, for whoever may write there. A press opens the microphone, and another closes it or takes back one that still waits for the browser; from the press on it holds the 9% wash and the text colour, and nothing pulses. What it is doing is said in 12px Warm Grey where the hint is ("Listening in American English. Press Dictate again to stop."), and in Signal Coral when it failed. While it listens the end of what is heard stands there instead, and a phrase goes into the box, at the caret, once it will not change any more. It never sends. While the browser gets a language ready the icon is the 12px spinner and the box can be typed in; the microphone then waits for a press of its own. It closes when the message is sent, when the page is hidden, and when anything modal covers the box: a drawer, a dialog, a dropped list, Find, a phone's sheet. What still waited for the browser then opens no microphone, and a language that comes later is not announced. In a browser that cannot do it on the device it stays in its place, off, and says why as any refused button does: at once where the browser has no such recogniser, and from the first press on where it lacks the language.
- **The panel:** one view of the product at a time, under its title and a close button (a back arrow on a phone). Its left edge is the handle: a one-pixel rule with an 11px hit area (25px under a finger) that shows a 7×36px pill grip on hover, while dragged and on focus, where the edge turns Link Blue. It is a separator with its width as its value: ← and → move it 16px (Shift, 64px), Home and End go to the narrowest and the widest, Enter goes back to 440px, and a double click does too.
- **Focus and Escape:** a panel takes the focus on its title as it opens. Escape closes the nearest thing that was opened, from inside it or from its button, and gives the focus back to the control that opened it; a field that answers Escape itself (a conversation's name being written) keeps it. While a drawer or a phone's sheet is open, what is under it is inert, the conversation's title with it, so the page takes a heading of its own that only a screen reader reads.
- **A question in place:** opened on its row, it comes into view whole, its buttons with it, 12px clear of the edge. It keeps its place there while the rest of its list is still landing around it, or the bar above it takes a row or gives one back, so its yes never moves under a finger. A person who has scrolled away from it is not brought back.
- **Under a finger:** what the room prints as a line of text and is pressed (Earlier messages, The whole board, All requirements, Read the cards again) takes 33px, over the blank around it.
- **With forced colours:** a contrast theme takes every background away, and what it said with it. The open conversation has a 4px edge in the theme's Highlight on its left, the open view's button one at its foot, as Dictate has while it is on, and a person's message a 1px border.

### For You (product room)
Its number counts what this person may answer; a proposal they can only read is listed and not counted. What waits for the person, in up to three groups, each an ordered list of Cabinet Ink items under a 12px semibold heading in Warm Grey. A group with nothing in it is not drawn, and the panel adds nothing the server does not list.
- **Proposals to confirm:** the title of what would be written down, who waits and since when, the proposal's text (cut like any long answer), the ask strip, then the button to the conversation that asked. A proposal the server gives no buttons for has only that button. One answered while the view is open stays in its place, with what the answer came to, until the view is opened again.
- **Nina is waiting for:** a decision, an answer, a "did it work?", a card whose work stopped. Each opens where it is answered: the card, or the conversation with the focus in its message box.
- **Requirements to settle:** each opens on its own row in Requirements, which takes the focus and is where it is accepted or dropped.

### The Answer Being Written (product room)
The role's bubble, at the end of the thread, from the moment it starts work until its answer lands in the same place.
- **Before the first word:** what the role is doing ("Nina is reading the board") in Warm Grey with the three dots, replaced as it moves.
- **As it is written:** the words, formatted as the answer will be, under "Nina · answering…". A Warm Grey caret, half an em wide, stands after the last word, inside the paragraph, item, cell or code block that holds it, and blinks once a second. The text is the server's, whole each time; the panel types nothing out by itself.
- **When the connection drops:** what was read stays, under "Nina · not finished", with no caret, until the answer or more of it comes.
- **When it lands:** it stays whole, however long, because the person was reading it; it can be closed like any long answer.
- **Following:** a reader at the end is kept there, at once and not by a smooth scroll. One who scrolled up is left where they are, and the pill comes: 32px, on Raised Ink with a Strong Rule edge and the Lift shadow, centred 14px above the thread's end, a down arrow and "Nina is still answering · Jump to the newest", or "Jump to the newest" alone for a line that has landed. It is on one line on a phone too. Pressing it puts the focus on the thread.
- **For a screen reader:** the thread is a log, which says each line once, as it lands. The bubble being written is busy and says nothing of its own; the head's status line says what the role is doing.

### The Conversation's Lines (product room)
- **A long answer:** one of more than about 120 words is cut between two of its blocks, a paragraph or an item of a list, at the place nearest to that, and never under a heading or a line that leads into what follows. Under a Hairline, a quiet small button, "Read the rest of the answer", with a down chevron, and "about 159 more words" beside it in Muted Pewter. It opens in place and becomes "Show less", with an arrow up. The focus stays on it, and closing keeps it where it was on screen. An answer with fewer than 20 words left to hide is shown whole.
- **A message that waits:** what is sent while the connection is down stands in the thread at full strength, under a 12px clock and "Waits to send: it goes when the conversation is back" in Warm Grey. It is no failure, so it takes no red and no toast. The message box is never disabled, and reading the history does not hold it back. A message left in another conversation is said on that conversation's row in the rail, because it goes only once that one is open.
- **A message that is held:** written in one's own conversation where the server opened the project room in its place, or opened nothing because the browser has none. It looks like one that waits, over "Not sent: this browser can only write to the project room", with two small buttons under it: "Send it to the project room", which opens the room and sends it there, and "Take it back", which puts its words after what is in the message box. Nothing sends it but the person. One with files offers only the second: the server keeps a file for the conversation it was attached in.
- **The offline row:** under the conversation's head, only while the connection is not there. 38px, on the Alarm wash with a coral-tinted rule under it: an alert icon and "Reconnecting", "Offline" or the server's own word for why it ended, in Signal Coral; what becomes of what is sent, in Warm Grey; and, while the page is not trying by itself, a small "Reconnect now" button.
- **The row that says who reads it:** in the same place and the same colours, only while the server gave the person something else than their own conversation. In Signal Coral, "The project reads what is written here", or "This browser has no conversation of its own"; under it, in Warm Grey at up to 90ch, why (this browser keeps no cookies from this page), what becomes of what is written and what to do; and "Try again", which asks for the conversation on a new connection. The message box is described by it, so it is heard there before a word is written.

### Who You Are, Unread
When the server could not say who this browser is, no page is opened on a guess (#456). An alarm note stands where the page would be: "Who you are could not be read", the server's reason, what follows from it, and "Read who you are again", busy while it is asked. The note and the page stay while it is asked again. The board is the one page still drawn, read only, with the same note; an open drawer carries the note instead, because the board is inert under it. The top bar lists the board and the page on screen, without "Floor" or the live-link pill, and the find box offers only to ask again.

### The Product Dock
The way to the product role from a project's other pages: its line, board, logs and costs. It is not offered on the floor, in the product room's own pages, to a credential without the product area, or for a project with no product role; a list of the products not read yet hides nothing, as the line's own bar does for its room.
- **The button:** in the top bar's right-hand group, before Find, beside the account controls: the 32px outlined icon button of the theme and sign-out controls, with the product icon and the name "Ask the product" for a screen reader and a tooltip. It has no count and no dot, and reads nothing while closed, as the core's PO button does: the conversation says what waits once it is open. The bar's room is the line's name's first, so below 1280px, where the bar already moves the theme and sign-out into More, the button goes with them and "Ask the product" is an entry of the More menu that opens the same drawer; at 320px the line's name keeps at least 70px.
- **The drawer:** the conversation of the product room, mounted and not redrawn: the same thread, presence, files, staged answers and composer, under a 52px head that names the conversation and says who reads it. It opens from the right, 400px wide and the whole screen on a phone, on Raised Ink with a Strong Rule left edge and the Pop shadow, over the scrim. It is modal like any drawer: focus stays inside it, Escape closes it and gives the focus back to the button. The head's two buttons, Room and Yours, choose the shared conversation or the person's own, as the product room's rail does, and the drawer opens on the one the room last had.
- **From a card or a pull request:** their drawers are modal too, so the bar's button is inert under them. Each drawer's head offers the way itself: a small plain "Ask the product" button with the product icon, beside the close button and named for what is open ("Ask the product about #42"). It opens the same drawer over the card's, one more layer: the card's drawer stays open under it, Escape closes the conversation first and gives the focus back to that button. The drawer is not made non-modal to reach the bar instead, because a drawer that leaves what is under it reachable would be the one drawer that breaks focus and modality. Offered only where the bar offers the dock, and to who may write to the product role.
- **What a message carries:** the page it was written on, and the project; a card only where the page is that project's own board with the card open, and a pull request's page (without its number, as the core's page sends it) where one is open. The page decides this, not the drawer.
- **Never:** a second conversation to maintain. Whatever the room draws, the dock draws, and a change to the thread is one change.

### Switch
32×18px pill on Raised Ink with a Field Edge outline and a 12px thumb. Checked fills with the text colour and the thumb turns ground-coloured, sliding 14px over 220ms. Never gold.

### Overlays, Notes and Loading
- **Dialogs and drawers:** Raised Ink, Strong Rule border, Pop shadow; dialogs 460px wide with a 10px corner, rising 10px into place; drawers 560px from the right with a single left border. Scrim at 62% ink. 220ms.
- **Toasts:** bottom-right, 380px, Raised Ink, 6px corner, Pop shadow, icon in green for done and coral for refused (with a coral-tinted border). A toast never lies over an open dialog, drawer or dropped panel. With one open, the toasts stand 10px left of it at the bottom, and where that leaves no room (a phone, where a drawer is the whole width), the overlay gives up a strip at the bottom for them instead: a drawer's foot rises, and a dialog is centred in the space above, at once, with a body read to its end kept at its end so the button just pressed stays in sight. The toasts move beside an overlay over 220ms on the out-expo curve. Pressing a toast never closes the dialog behind it. The same words said again replace the toast that says them. An error stays until dismissed; a refusal the page keeps where the act was asked leaves after 12 seconds. A merge gate keeps it in a line beside its buttons, as it keeps what the last answer ended with.
- **A refused act:** the server's sentence in a coral-tinted note with the alert icon, beside the control that was pressed, or under the buttons of its dialog. It outlives the control: when a role was taken away the control goes and the note stays, and takes the focus the control held, until the act is asked again or the page is left. The word a program branches on is never shown; without a sentence it says "The server refused this" and the status. An act with no place of its own (a card moved, a switch turned) says it in a toast that stays until it is dismissed.
- **Notes:** a sentence that stands where content would be. Empty: dashed Slot Edge, 6px corner, Warm Grey. Unread: solid coral outline at 45% on Alarm wash, announced as a status. Unread is never drawn as empty.
- **Skeletons:** shapes that match what will land, on a Raised Ink shimmer sweeping every 1.4s, the only gradient in the system.
- **Icons:** one drawn set on a 16px grid, 1.5px stroke, round caps and joins, inline SVG, decorative by default; the control carries the name. The product room adds four on the same grid: sidebar (the rail), requirements (a checked sheet), system (three linked nodes) and arrow up (back to an ask above, or a long answer closed), the pair of the arrow down that leads to the newest line. The microphone is the message boxes'.

### Named Rules
**The Three Tiers Rule.** Primary decides, plain redirects, quiet ends or dismisses. No fourth tier and no coloured buttons; an ask's answers keep these tiers on ink, on the plate and on stock.

**The Answer In Place Rule.** Answers are drawn on the ask itself (the plate, the strip, the Needs you item, the line page) with the same buttons in the same order; answering never opens another page. An answer that is not this person's to give is not drawn, and the ask keeps its question. The production release alone stays, at 45% and still in the tab order, with the server's reason in 12px beside it, because production waits and the person has to know that somebody else gives it.

**The Named Tile Rule.** A census tile never stands alone: every group is named under its tiles in words, and stopped is an outline where need you is filled, because gold and the two coral states are not told apart by colour alone.

**The Line Speaks For Itself Rule.** The floor's verdict speaks for the factory. A cause the server ties to a line is said on that line's row and in Needs you; the verdict names the line as a tag and does not write its sentence again.

## Do's and Don'ts

### Do:
- **Do** put each live card in the slot of the station it is at, as cream stock with a 5px gold band, number and cost on top, title, one detail line, and the station time and run time right-aligned in the foot.
- **Do** give the oldest ask the red plate and every other ask a strip; keep the held card in its own slot and open the ask beneath the stations with the notch pointing at it.
- **Do** use Reversed-Plate Red for red on cream and Signal Coral for red on ink.
- **Do** fill the checked switch, the selected tab and the primary button with the text colour (cream on dark, ink on light).
- **Do** draw unread as a sentence in a solid coral note and empty as a dashed slot with a sentence; never let one look like the other.
- **Do** keep tabular numerals and right-aligned times, and use the one 16px, 1.5px-stroke icon set inline.
- **Do** stop card travel, the plate's turn, the blinking dot, the caret and the shimmer under reduced motion.

### Don't:
- **Don't** use gold for anything but a moving card: not for warnings, selections, highlights, findings, chart strokes, chat tints or switch states.
- **Don't** put a second reversed plate on screen or reverse an ink container.
- **Don't** put a printed band on an ink container (board columns, panels, Needs you items, requirement cards), and don't round a band's top corners.
- **Don't** use gradients (the loading shimmer excepted), glows, grain or texture.
- **Don't** set uppercase letter-spaced eyebrows or kickers above headings; the cabinet's station header row is the one uppercase line and it stays in the cabinet.
- **Don't** fall back to a status table with pills and a separate inbox that sends the operator elsewhere to answer.
- **Don't** load fonts or icons from another host; Archivo Variable and the icon set are bundled.
