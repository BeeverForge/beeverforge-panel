// The prototype's behaviour (BeeverForge/beeverforge-panel#225). Plain DOM, no build, no request:
// every reply, answer and refusal below is scripted, and the delays stand in for the server.
// What the prototype shows: a sent message on screen at once; an answer streaming in while the
// person reads, scrolls and writes; a confirmation on the message that asked for it; secondary
// panels closed until asked for, one at a time, resizable; a long answer opened on request; and
// in-page confirmations where the page used the browser's dialog boxes.
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const q = new URLSearchParams(location.search);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wideMq = matchMedia("(min-width: 1280px)");
const phoneMq = matchMedia("(max-width: 760px)");

// ── icons: the panel's one drawn set (src/ui/Icon.tsx), 16 px grid, 1.5 px stroke; five are new ──
const ICONS = {
  search: '<circle cx="7" cy="7" r="4.75"/><path d="M10.6 10.6 14 14"/>',
  theme: '<circle cx="8" cy="8" r="6"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" stroke="none"/>',
  board: '<rect x="2" y="2.5" width="3.5" height="11" rx="1"/><rect x="6.25" y="2.5" width="3.5" height="7" rx="1"/><rect x="10.5" y="2.5" width="3.5" height="9" rx="1"/>',
  line: '<path d="M2 4h12"/><path d="M2 8h12"/><path d="M2 12h12"/><path d="M5.5 2.5v11"/>',
  costs: '<path d="M2.5 13.5h11"/><path d="M4 11V8"/><path d="M7 11V4.5"/><path d="M10 11V6.5"/><path d="M13 11V3"/>',
  logs: '<path d="M3 4h10"/><path d="M3 8h10"/><path d="M3 12h6"/>',
  product: '<path d="M3 3.5h10v7H8l-3 2.5v-2.5H3z"/>',
  check: '<path d="m3.5 8.5 3 3 6-7"/>',
  close: '<path d="m4 4 8 8"/><path d="m12 4-8 8"/>',
  chevronDown: '<path d="m3.5 6 4.5 4.5L12.5 6"/>',
  arrowLeft: '<path d="M13 8H3"/><path d="m7 4-4 4 4 4"/>',
  clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
  alert: '<path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3"/><path d="M8 11.25v.25"/>',
  refresh: '<path d="M13 4.5V2.5"/><path d="M13 4.5h-2"/><path d="M12.6 4.4A5.5 5.5 0 1 0 13.5 8"/>',
  edit: '<path d="M10.5 3 13 5.5 6 12.5H3.5V10z"/>',
  plus: '<path d="M8 3v10"/><path d="M3 8h10"/>',
  more: '<circle cx="3.5" cy="8" r=".75" fill="currentColor"/><circle cx="8" cy="8" r=".75" fill="currentColor"/><circle cx="12.5" cy="8" r=".75" fill="currentColor"/>',
  paperclip: '<path d="M10.5 5 6 9.5a1.4 1.4 0 0 0 2 2L13 6.5a2.8 2.8 0 0 0-4-4L4 7.5a4.2 4.2 0 0 0 6 6L13.5 10"/>',
  send: '<path d="M8 13V3"/><path d="m4 7 4-4 4 4"/>',
  file: '<path d="M4 2h5l3 3v9H4z"/><path d="M9 2v3h3"/>',
  user: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.8-2.3 2.7-3.5 5-3.5s4.2 1.2 5 3.5"/>',
  // new, drawn on the same grid
  sidebar: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M6.5 2.5v11"/>',
  reqs: '<rect x="3.25" y="2" width="9.5" height="12" rx="1"/><path d="m5.75 8.25 1.5 1.5 3-3.25"/>',
  system: '<circle cx="4" cy="4" r="1.75"/><circle cx="12" cy="4" r="1.75"/><circle cx="8" cy="12" r="1.75"/><path d="M5.75 4h4.5"/><path d="m4.9 5.6 2.2 4.8"/><path d="m11.1 5.6-2.2 4.8"/>',
  arrowDown: '<path d="M8 3v10"/><path d="m4 9 4 4 4-4"/>',
  arrowUp: '<path d="M8 13V3"/><path d="m4 7 4-4 4 4"/>',
};
const icon = (name, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

// ── the synthetic product: harbour-ledger, as the test bed seeds it, with Nina as its product role ──
const AGENT = "Nina";

const LONG = `Today the close runs in five steps, in this order:

1. The clerk reconciles every bank account for the month. Each reconciled line keeps the date it was matched.
2. Supplier invoices booked after the 25th are checked against their delivery notes.
3. Accruals are posted for goods received but not yet invoiced.
4. The controller reviews the trial balance and the aged-debt report.
5. Finance closes the month.

What the ledger does for you at each step:
- Step 1: the weekly reconciliation export (requirement 1) gives finance the reconciled lines as a CSV file. Its card, #1, is being built now.
- Step 2: nothing yet. Once requirement 2 ships, a likely duplicate invoice is flagged before it is paid; its card, #2, waits in TO-DO.
- Step 4: the aged-debt report groups open invoices into four age buckets. Nobody asked for that grouping: it was read from the code (requirement 4), so it is not a promise until someone accepts it.

What the ledger does not do:
- It does not lock a closed month. That is requirement 3, still proposed.
- It does not check that accruals are reversed the next month.
- It does not hold the close while something is unresolved.

If any of these should change, say so here and I will draft it as a requirement for you to confirm.`;

const draftReply = (title) => `I can write that down as a requirement:

**${title}**

- Asked by: you
- What must be true: I will draft the criteria with you before anything is built.

It lands as *proposed*; nothing is built until somebody accepts it.`;

const DUP = "The month-end close waits while a likely duplicate supplier invoice is unresolved";
const DUP_REPLY = `${draftReply(DUP)}\nIt sits beside requirement 2, which flags a likely duplicate before it is paid.`;

const CREDIT = `Yes, it can, but requirement 2 does not ask for it today.
It flags an invoice with the same supplier, number and amount as a booked one; a credit note booked twice passes it.

Two ways to cover credit notes:
- widen requirement 2 so it names them, before its card (#2) starts;
- write a separate requirement, so card #2 is not held up.

Card #2 waits in TO-DO, so widening requirement 2 now undoes nothing that was built. Shall I draft the change for you to confirm?`;

const ask = (title, extra = {}) => ({
  state: "waiting",
  approve: "Confirm and record",
  reject: "Do not record",
  typed: "Or just reply yes or no.",
  records: `Recorded: a proposed requirement — “${title}”`,
  ...extra,
});

const CONVS = [
  { id: "room", title: "Project room", room: true, last: "controller: Then I hold the November close until it ships.", when: "Yesterday" },
  { id: "close", title: "Month-end close", last: "Nina: I can write that down as a requirement.", when: "09:13" },
  { id: "suppliers", title: "Supplier list", last: "Nina: The supplier list is split into pages of 50.", when: "Mon" },
  { id: "vat", title: "VAT numbers", last: "You: Which countries does the check cover?", when: "2 Dec" },
];

const THREADS = {
  close: () => [
    { day: "Yesterday" },
    { id: "m1", who: "me", time: "16:38", state: "received", text: "What did we ship for the ledger last week?" },
    {
      id: "a1",
      who: "agent",
      time: "16:38",
      text: "Two things shipped last week:\n- EU customers' VAT numbers are checked when a customer is created; a malformed one is refused with an example of the right shape.\n- The supplier list is split into pages of 50.\n\nBoth are merged and live.",
    },
    { id: "m2", who: "me", time: "16:44", state: "received", text: "Finance wants the weekly export to show the cost centre too." },
    {
      id: "a2",
      who: "agent",
      time: "16:44",
      text: draftReply("The weekly reconciliation export shows the cost centre of each line"),
      ask: ask("The weekly reconciliation export shows the cost centre of each line", { state: "answered", answer: "Confirm and record", at: "16:45", req: 5 }),
    },
    { day: "Today" },
    { id: "m3", who: "me", time: "09:02", state: "received", text: "How does the month-end close work today, step by step?" },
    { id: "a3", who: "agent", time: "09:03", text: LONG, cut: 2 },
    { id: "m4", who: "me", time: "09:12", state: "received", text: "I need the month-end close to stop when a supplier invoice looks paid twice.\nNot just a warning: the close should wait until someone has looked." },
    { id: "a4", who: "agent", time: "09:13", text: DUP_REPLY, ask: ask(DUP) },
  ],
  room: () => [
    { day: "Yesterday" },
    { id: "r1", who: "person", speaker: "finance-lead", time: "15:02", text: "@Nina is the duplicate invoice flag in this month's release?" },
    { id: "r2", who: "agent", time: "15:03", text: "Not yet. Requirement 2 is accepted, and its card, #2 Flag duplicate supplier invoices, waits in TO-DO.\nIt starts at the next pickup; I will say here when it ships." },
    { id: "r3", who: "person", speaker: "controller", time: "15:20", text: "Then I hold the November close until it ships.\nFinance, please post nothing after the 28th." },
    { day: "Today" },
    { id: "r4", who: "me", time: "08:55", state: "received", text: "Agreed. I will ask Nina for a stop in the close itself." },
  ],
  suppliers: () => [
    { day: "Monday" },
    { id: "s1", who: "me", time: "11:20", state: "received", text: "The supplier list takes ages to open. Can it load faster?" },
    { id: "s2", who: "agent", time: "11:21", text: "The supplier list is split into pages of 50 since last week, so it opens with the first 50.\nSearch still covers every supplier." },
  ],
  vat: () => [
    { day: "2 December" },
    { id: "v1", who: "agent", time: "10:02", text: "The VAT number check shipped: a malformed number is refused when a customer is created, with an example of the right shape." },
    { id: "v2", who: "me", time: "10:05", state: "received", text: "Which countries does the check cover?" },
    { id: "v3", who: "agent", time: "10:05", text: "Every EU country, by the format each one publishes. Customers outside the EU are not checked." },
  ],
  new: () => [],
};

const REQS = [
  { n: 1, title: "Finance can download the week's reconciled lines", status: "accepted", by: "finance-lead", date: "2 Oct" },
  { n: 2, title: "A likely duplicate supplier invoice is flagged before it is paid", status: "accepted", by: "finance-lead", date: "9 Oct" },
  { n: 3, title: "Nobody posts into a month finance has closed", status: "proposed", by: "controller", date: "3 Nov", question: "Should a correcting entry be allowed into a locked period with a second approval?" },
  { n: 4, title: "The aged-debt report groups invoices into four age buckets", status: "observed", fromCode: true, date: "20 Oct" },
  { n: 5, title: "The weekly reconciliation export shows the cost centre of each line", status: "proposed", by: "you", date: "yesterday" },
];

const CARDS = [
  { ref: "1", title: "Weekly reconciliation export", column: "In progress", building: true },
  { ref: "2", title: "Flag duplicate supplier invoices", column: "TO-DO" },
  { ref: "3", title: "Currency rounding on multi-line credit notes", column: "TO-DO" },
  { ref: "4", title: "Show the posting period on every journal entry", column: "Backlog" },
  { ref: "5", title: "Lock a period after the month-end close", column: "Backlog" },
  { ref: "6", title: "Bank statement import for CAMT.053 files", column: "Backlog" },
];

const DOCS = [
  { folder: "", items: [{ path: "README.md", title: "Harbour Ledger: what it is for", type: "markdown" }] },
  {
    folder: "finance/",
    items: [
      { path: "finance/close-calendar.xlsx", title: "close-calendar.xlsx", type: "spreadsheet", unread: "this kind of file is not read yet" },
      { path: "finance/month-end-close.md", title: "The month-end close, step by step", type: "markdown" },
      { path: "finance/suppliers.md", title: "How a supplier is set up", type: "markdown" },
    ],
  },
  { folder: "policies/", items: [{ path: "policies/audit-log.md", title: "What the audit log must keep", type: "markdown" }] },
];

// ── state ────────────────────────────────────────────────────────────────────────────────────
const S = {
  scenario: q.get("s") || "thread",
  conv: "close",
  convs: CONVS.map((c) => ({ ...c })),
  threads: {},
  rail: wideMq.matches,
  panel: null,
  opener: null,
  panelW: 440,
  expanded: new Set(),
  menu: null,
  confirm: null,
  said: {},
  link: "live",
  unread: "",
  loading: false,
  agendaUnread: "",
  draft: "",
  streaming: null,
  queue: [],
  seq: 0,
};
const reqs = REQS.map((r) => ({ ...r }));
const thread = () => (S.threads[S.conv] ??= (THREADS[S.conv] ?? THREADS.new)());
const current = () => S.convs.find((c) => c.id === S.conv) ?? { id: S.conv, title: "New conversation" };
const now = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const mint = () => `x${++S.seq}`;

/** What the role waits for from the person (`product_agenda`): each item opens where it is answered. */
const AGENDA = [
  { kind: "An answer", where: "on requirement 3", conv: "close", when: "asked 3 Nov", what: "Should a correcting entry be allowed into a locked period with a second approval?", open: "Answer in Month-end close", text: "About requirement 3: a correcting entry " },
  { kind: "Did it work?", where: "in Supplier list", conv: "suppliers", when: "since Mon", what: "The supplier list opens with the first 50 suppliers. Does it open fast enough now?", open: "Answer in Supplier list", text: "The supplier list " },
];

/** What waits for the person: the proposals waiting in their conversations, what the role waits
 *  for (the agenda), and the requirements nobody has accepted or dropped. */
function waiting() {
  const asks = [];
  for (const [id, t] of Object.entries(S.threads)) for (const m of t) if (m.ask && (m.ask.state === "waiting" || m.ask.state === "sending")) asks.push({ conv: id, m });
  if (!S.threads.close) asks.push({ conv: "close", m: THREADS.close().find((m) => m.id === "a4") });
  const settle = reqs.filter((r) => r.status === "proposed" || r.status === "observed");
  const agenda = AGENDA.filter((a) => !(S.answered ?? new Set()).has(a.kind));
  return { asks, settle, agenda, count: asks.length + settle.length + agenda.length };
}

// ── markdown, as the role writes it: paragraphs, single line breaks, lists ─────────────────────
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`(.+?)`/g, "<code>$1</code>");
function blocksOf(text) {
  return text.split(/\n{2,}/).filter((b) => b.length);
}
function md(text) {
  return blocksOf(text)
    .map((block) => {
      const out = [];
      let run = null;
      for (const line of block.split("\n")) {
        const kind = /^- /.test(line) ? "ul" : /^\d+\. /.test(line) ? "ol" : "p";
        if (!run || run.kind !== kind) out.push((run = { kind, lines: [] }));
        run.lines.push(kind === "p" ? line : line.replace(/^(- |\d+\. )/, ""));
      }
      return out.map((r) => (r.kind === "p" ? `<p>${r.lines.map(inline).join("<br>")}</p>` : `<${r.kind}>${r.lines.map((l) => `<li>${inline(l)}</li>`).join("")}</${r.kind}>`)).join("");
    })
    .join("");
}
const words = (text) => (text.match(/\S+/g) ?? []).length;

// ── the conversations ───────────────────────────────────────────────────────────────────────
function renderRail() {
  const rail = $("#rail");
  rail.hidden = !S.rail;
  const row = (c) => {
    const on = c.id === S.conv;
    const menu = S.menu === c.id;
    const conf = S.confirm?.kind === "delete" && S.confirm.id === c.id;
    const ren = S.confirm?.kind === "rename" && S.confirm.id === c.id;
    if (c.gone) return `<li class="conv"><p class="said" role="status">Deleted “${esc(c.title)}”. What it became in the product stays.</p></li>`;
    return `<li class="conv"${on ? " data-current" : ""}>
      ${
        ren
          ? `<input class="rename" id="rename-${c.id}" value="${esc(c.title)}" aria-label="Name of the conversation" data-rename="${c.id}">`
          : `<button type="button" class="convOpen" data-act="open-conv" data-id="${c.id}"${on ? ' aria-current="true"' : ""}><b>${c.room ? "# " : ""}${esc(c.title)}</b><time>${esc(c.when)}</time><span>${esc(c.last)}</span></button>`
      }
      ${
        c.room || ren
          ? ""
          : `<button type="button" class="btn sm icon quiet convMore" data-act="conv-menu" data-id="${c.id}" aria-label="More for “${esc(c.title)}”" aria-expanded="${menu}"${menu ? ` aria-controls="menu-${c.id}"` : ""}>${icon("more")}</button>`
      }
      ${
        menu
          ? `<div class="menu" id="menu-${c.id}" role="group" aria-label="“${esc(c.title)}”"><button type="button" data-act="rename" data-id="${c.id}">${icon("edit", 14)}Rename</button><button type="button" data-act="delete-ask" data-id="${c.id}">${icon("close", 14)}Delete…</button></div>`
          : ""
      }
      ${
        conf
          ? `<div class="confirm" role="group" aria-labelledby="del-${c.id}"><p id="del-${c.id}"><b>Delete “${esc(c.title)}”?</b> <span class="why">What you said in it is erased. What it already became in the product, a requirement or a card, stays.</span></p><div class="confirmRow"><button type="button" class="btn sm armed" data-act="delete-do" data-id="${c.id}">Delete conversation</button><button type="button" class="btn sm quiet" data-act="cancel">Keep it</button></div></div>`
          : ""
      }
    </li>`;
  };
  const room = S.convs.filter((c) => c.room);
  const mine = S.convs.filter((c) => !c.room);
  rail.innerHTML = `
    <div class="railHead">
      <h2 id="rail-title">Conversations</h2>
      <button type="button" class="btn icon quiet" data-act="rail-toggle" aria-label="${wideMq.matches ? "Hide the conversations" : "Close the conversations"}" aria-expanded="true" aria-controls="rail">${icon(wideMq.matches ? "sidebar" : "close")}</button>
    </div>
    <div class="railBody">
      <button type="button" class="btn" data-act="new">${icon("plus", 14)}New conversation</button>
      <h3 class="railSec">Shared with the project</h3>
      <ul class="convs">${room.map(row).join("")}</ul>
      <h3 class="railSec">Only you</h3>
      <ul class="convs">${mine.map(row).join("")}</ul>
    </div>
    <p class="railNote">${current().room ? "The project room: everybody on the project reads and writes here, and Nina answers a message that mentions @Nina." : "Only you can read this conversation."}</p>`;
  drawer();
}

/** Below 1280 px the rail is a drawer, and on a phone the panel is a sheet: what is behind them is inert. */
function drawer() {
  const railOver = S.rail && !wideMq.matches;
  const sheet = S.panel && phoneMq.matches;
  $("#scrim").hidden = !railOver;
  $("#chat").inert = railOver || sheet;
  $("#panel").inert = railOver;
}

// ── the conversation's head ──────────────────────────────────────────────────────────────────
const PANELS = [
  { id: "reqs", label: "Requirements", icon: "reqs" },
  { id: "cards", label: "Cards", icon: "board" },
  { id: "docs", label: "Documents", icon: "file" },
  { id: "system", label: "System", icon: "system" },
];
function renderHead() {
  const c = current();
  const w = waiting();
  const showToggle = !(S.rail && wideMq.matches);
  $("#chatHead").innerHTML = `
    ${showToggle ? `<button type="button" class="btn icon quiet" data-act="rail-toggle" aria-label="Show the conversations" aria-expanded="${S.rail}" aria-controls="rail">${icon("sidebar")}</button>` : ""}
    <div class="titleBox"><h1 id="chat-title">${c.room ? "# " : ""}${esc(c.title)}</h1><span class="scope">${c.room ? "Shared" : "Private"}</span></div>
    <nav class="panelSwitch" aria-label="The product">
      <button type="button" class="pbtn you" data-panel="you" aria-pressed="${S.panel === "you"}" aria-controls="panel"${w.count && !S.agendaUnread ? " data-waiting" : ""}>
        ${S.agendaUnread ? icon("alert", 14) : `<i class="dot" data-tone="${w.count ? "alarm" : ""}" aria-hidden="true"></i>`}<span class="lbl">For you</span>${S.agendaUnread ? '<span class="sr-only">: could not be read</span>' : `<b>${w.count}</b><span class="sr-only"> waiting</span>`}
      </button>
      ${PANELS.map((p) => `<button type="button" class="pbtn" data-panel="${p.id}" aria-pressed="${S.panel === p.id}" aria-controls="panel" aria-label="${p.label}" title="${p.label}">${icon(p.icon)}<span class="lbl">${p.label}</span></button>`).join("")}
    </nav>`;
  const bar = $("#linkBar");
  bar.hidden = S.link !== "offline";
  bar.innerHTML =
    S.link === "offline"
      ? `<b>${icon("alert", 14)}Offline</b><span>The conversation is reconnecting, next try in 8 s. What you send waits here.</span><button type="button" class="btn sm" data-act="reconnect">${icon("refresh", 14)}Reconnect now</button>`
      : "";
}

// ── the thread ───────────────────────────────────────────────────────────────────────────────
function askHTML(m) {
  const a = m.ask;
  const id = `ask-${m.id}`;
  if (a.state === "waiting")
    return `<div class="ask" id="${id}" data-state="waiting" role="group" aria-labelledby="${id}-t ${id}-s">
      <div class="askRow">
        <p class="askWhat"><b id="${id}-t">Waiting for your answer</b><span id="${id}-s">${esc(a.typed)}</span></p>
        <div class="askBtns">
          <button type="button" class="btn primary" data-act="answer" data-yes="1" data-id="${m.id}">${esc(a.approve)}</button>
          <button type="button" class="btn" data-act="answer" data-yes="0" data-id="${m.id}">${esc(a.reject)}</button>
        </div>
      </div>
    </div>`;
  if (a.state === "sending")
    return `<div class="ask" id="${id}" data-state="waiting" role="status"><div class="done"><span class="spinner" aria-hidden="true"></span><p>Your answer: ${esc(a.answer)}<small>sending…</small></p></div></div>`;
  if (a.state === "refused")
    return `<div class="ask" id="${id}" data-state="refused" role="status">
      <div class="askRow">
        <p class="askWhat"><b>Refused</b><span>${esc(a.said)}</span></p>
        <div class="askBtns"><button type="button" class="btn" data-act="prefill" data-text="Please draft it again: ${esc(DUP.toLowerCase())}.">Ask Nina to draft it again</button></div>
      </div>
      <p class="askWhen">Your answer: ${esc(a.answer)} · ${esc(a.at)}</p>
    </div>`;
  const ok = a.state === "answered";
  return `<div class="ask" id="${id}" data-state="${ok ? "answered" : "declined"}" role="status">
    <div class="done">${icon(ok ? "check" : "close", 14)}<p>${esc(ok ? a.records : "Not recorded. Nothing was written.")}
      <small>Your answer: ${esc(a.answer)} · ${esc(a.at)}${ok && a.req ? ` · <a href="#req-${a.req}" data-act="open-req" data-n="${a.req}">Requirement ${a.req}</a>` : ""}</small></p></div>
  </div>`;
}

function agentBody(m) {
  if (m.streaming && !m.text) return `<p class="stage">${esc(AGENT)} is ${esc(m.stage)}<span class="beat" aria-hidden="true"><i></i><i></i><i></i></span></p>`;
  const blocks = blocksOf(m.text);
  if (m.cut && !S.expanded.has(m.id) && blocks.length > m.cut) {
    const rest = words(blocks.slice(m.cut).join(" "));
    return `<div class="md">${md(blocks.slice(0, m.cut).join("\n\n"))}</div>
      <div class="more"><button type="button" class="btn sm quiet" data-act="expand" data-id="${m.id}" aria-expanded="false" aria-controls="${m.id}">${icon("chevronDown", 14)}Read the rest of the answer</button><span>about ${rest} more words</span></div>`;
  }
  const lessBtn = m.cut ? `<div class="more"><button type="button" class="btn sm quiet" data-act="expand" data-id="${m.id}" aria-expanded="true" aria-controls="${m.id}">${icon("arrowUp", 14)}Show less</button></div>` : "";
  return `<div class="md">${md(m.text)}</div>${lessBtn}`;
}

function msgHTML(m) {
  if (m.day) return `<p class="day">${esc(m.day)}</p>`;
  if (m.who === "me") {
    let foot = `${esc(m.time)} · received`;
    let tone = "";
    if (m.state === "sending") foot = "sending…";
    if (m.state === "waits") foot = `${icon("clock", 12)}Waits to send: it goes when the conversation is back`;
    if (m.state === "refused") {
      tone = "alarm";
      foot = `${icon("alert", 12)}Not delivered: ${esc(m.why)}`;
    }
    const files = m.file ? `<span class="foot">${icon("file", 12)}${esc(m.file)}</span>` : "";
    const acts = m.state === "refused" ? `<span class="foot"><button type="button" class="btn sm" data-act="resend" data-id="${m.id}">Send without the file</button><button type="button" class="btn sm quiet" data-act="edit" data-id="${m.id}">Edit</button></span>` : "";
    return `<article class="msg" data-who="me" data-state="${m.state}" id="${m.id}" aria-label="You, ${esc(m.time)}"><div class="bubble">${esc(m.text)}</div>${files}<span class="foot"${tone ? ` data-tone="${tone}"` : ""}>${foot}</span>${acts}</article>`;
  }
  if (m.who === "person")
    return `<article class="msg" data-who="person" id="${m.id}" aria-label="${esc(m.speaker)}, ${esc(m.time)}"><span class="who">${esc(m.speaker)}<time>${esc(m.time)}</time></span><div class="bubble">${esc(m.text)}</div></article>`;
  return `<article class="msg" data-who="agent" id="${m.id}" aria-label="${AGENT}, ${m.streaming ? "answering" : esc(m.time)}"${m.streaming ? ' aria-busy="true"' : ""}>
    <span class="who">${AGENT}<time>${m.streaming ? "answering…" : esc(m.time)}</time></span>
    <div class="bubble">${agentBody(m)}</div>
    ${m.ask && !m.streaming ? askHTML(m) : ""}
  </article>`;
}

function renderThread() {
  const el = $("#thread");
  if (S.loading) {
    el.setAttribute("aria-busy", "true");
    el.innerHTML = `<div class="lane">
      <p class="sr-only">Reading the conversation…</p>
      ${[["me", "38%", 44], ["agent", "72%", 112], ["me", "52%", 64], ["agent", "64%", 88]]
        .map(([who, w, h]) => `<div class="msg" data-who="${who}" style="width:100%;align-items:${who === "me" ? "flex-end" : "flex-start"}">${who === "agent" ? '<span class="sk" style="width:44px;height:11px"></span>' : ""}<span class="sk skBubble" style="width:${w};height:${h}px"></span></div>`)
        .join("")}
    </div>`;
    return;
  }
  el.removeAttribute("aria-busy");
  if (S.unread) {
    el.innerHTML = `<div class="lane"><div class="note" data-tone="alarm" role="status">${icon("alert")}<div><p><b>This conversation could not be read.</b> ${esc(S.unread)}</p><p>What you write below stays here and is sent once the conversation is back.</p><button type="button" class="btn sm" data-act="reread">${icon("refresh", 14)}Read it again</button></div></div>${thread()
      .filter((m) => m.state === "waits")
      .map(msgHTML)
      .join("")}</div>`;
    return;
  }
  const t = thread();
  if (!t.length) {
    const ideas = ["What is being built right now?", "What waits on me?", "What did we ship last week?"];
    el.innerHTML = `<div class="lane"><section class="welcome" aria-labelledby="welcome-t">
      <h2 id="welcome-t">Ask ${AGENT} about the product, in your own words</h2>
      <p>What is being built, what shipped, what you need next. When you ask for something new, ${AGENT} drafts it as a requirement, and nothing is written down until you confirm it.</p>
      <div class="ideas">${ideas.map((i) => `<button type="button" class="idea" data-act="prefill" data-text="${esc(i)}">${esc(i)}</button>`).join("")}</div>
      <p class="hint">Only you can read this conversation. The project room is where everybody on the project talks.</p>
    </section></div>`;
    return;
  }
  el.innerHTML = `<div class="lane">${t.map(msgHTML).join("")}</div>`;
  watchAsk();
}

function rerenderMsg(m) {
  const el = document.getElementById(m.id);
  if (el) el.outerHTML = msgHTML(m);
  watchAsk();
}

// ── following the end of the thread, and the two pills ────────────────────────────────────────
let atEnd = true;
const threadEl = () => $("#thread");
function toEnd(smooth) {
  const el = threadEl();
  el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduced ? "smooth" : "auto" });
}
function onScroll() {
  const el = threadEl();
  atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  if (atEnd) $("#toEnd").hidden = true;
}
function showToEnd() {
  const b = $("#toEnd");
  b.innerHTML = `${icon("arrowDown", 14)}${S.streaming ? `${AGENT} is still answering · Jump to the newest` : "Jump to the newest"}`;
  b.hidden = false;
}
let askObserver;
function watchAsk() {
  askObserver?.disconnect();
  const pill = $("#toAsk");
  const target = $('.ask[data-state="waiting"]', threadEl());
  pill.hidden = true;
  if (!target) return;
  askObserver = new IntersectionObserver(
    ([e]) => {
      const above = !e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0);
      pill.hidden = !above;
      pill.innerHTML = `<i class="dot" aria-hidden="true"></i>${AGENT} waits for your answer${icon("arrowUp", 14)}`;
    },
    { root: threadEl(), threshold: 0.6 },
  );
  askObserver.observe(target);
}
function goToAsk() {
  const a = $('.ask[data-state="waiting"]', threadEl());
  if (!a) return;
  a.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
  $(".btn.primary", a)?.focus({ preventScroll: true });
}

// ── sending: on screen at once, confirmed after ──────────────────────────────────────────────
function push(m) {
  const t = thread();
  const day = !t.some((x) => x.day === "Today");
  if (day) t.push({ day: "Today" });
  t.push(m);
  const lane = $(".lane", threadEl());
  if (day || !lane || S.unread || !$(".msg", lane)) renderThread();
  else lane.insertAdjacentHTML("beforeend", msgHTML(m));
}
function send(text) {
  text = text.trim();
  if (!text) return;
  const m = { id: mint(), who: "me", time: now(), text, state: S.link === "offline" ? "waits" : "sending" };
  push(m);
  const c = current();
  if (c.id) c.last = `You: ${text.split("\n")[0]}`;
  toEnd(true);
  atEnd = true;
  if (m.state === "waits") return;
  setTimeout(() => {
    m.state = "received";
    rerenderMsg(m);
  }, 350);
  const reply = replyTo(text);
  if (S.streaming) S.queue.push(reply);
  else setTimeout(() => stream(reply), 500);
}
function replyTo(text) {
  if (/credit note/i.test(text)) return { text: CREDIT };
  if (/\b(need|should|must|want|has to)\b/i.test(text)) {
    const title = text.split("\n")[0].replace(/^(i|we) (need|want) /i, "").replace(/[.!?]+$/, "");
    const t = title.charAt(0).toUpperCase() + title.slice(1);
    return { text: draftReply(t), ask: ask(t) };
  }
  if (/built|building/i.test(text)) return { text: "Card #1, Weekly reconciliation export, is being built now: it is at the code station.\nCards #2 and #3 wait in TO-DO and start at the next pickups." };
  if (/wait/i.test(text)) return { text: "Six things wait for you:\n- a requirement I drafted in Month-end close, for your yes;\n- an answer on requirement 3, and whether the supplier list opens fast enough now;\n- requirements 3 and 5, proposed, to accept or drop;\n- requirement 4, read from the code, to confirm or drop.\n\nThey are all under For you, at the top of this conversation." };
  return { text: "I have noted that. I will check it against the written requirements and come back to you here with what I find." };
}

/** An answer as the role writes it: the stage it is at first, then the words as they come. */
function stream(reply, at = 0, frozen = false) {
  const m = { id: mint(), who: "agent", time: "", text: "", stage: "reading the requirements and the board", streaming: true, full: reply.text, ask: reply.ask };
  S.streaming = m;
  push(m);
  if (atEnd) toEnd(true);
  const tokens = reply.text.match(/\S+\s*/g) ?? [];
  let i = 0;
  const paint = () => {
    const el = document.getElementById(m.id);
    if (!el) return;
    const body = $(".bubble", el);
    m.text = tokens.slice(0, i).join("");
    body.innerHTML = agentBody(m);
    const md = $(".md", body);
    if (md) {
      let last = md;
      while (last.lastElementChild) last = last.lastElementChild;
      if (last.tagName === "BR") last = last.parentElement;
      last.insertAdjacentHTML("beforeend", '<span class="caret" aria-hidden="true"></span>');
    }
    if (atEnd) toEnd(false);
    else showToEnd();
  };
  const done = () => {
    m.streaming = false;
    m.text = reply.text;
    m.time = now();
    S.streaming = null;
    rerenderMsg(m);
    if (atEnd) toEnd(true);
    else showToEnd();
    renderHead();
    if (S.panel === "you") renderPanel();
    const next = S.queue.shift();
    if (next) setTimeout(() => stream(next), 400);
  };
  if (frozen) {
    i = Math.round(tokens.length * at);
    paint();
    return m;
  }
  setTimeout(function tick() {
    if (!S.streaming || S.streaming !== m) return;
    i = Math.min(tokens.length, i + 1 + Math.floor(Math.random() * 3));
    paint();
    if (i >= tokens.length) done();
    else setTimeout(tick, 55);
  }, 1100);
  return m;
}

/** A click on a proposal: the answer is drawn at once, the server's sentence replaces it. */
function answer(id, yes) {
  const m = Object.values(S.threads).flat().find((x) => x.id === id) ?? null;
  if (!m?.ask) return;
  const a = m.ask;
  // Focus stays where the answer was given: on the ask in the thread, which the answer replaces.
  const inThread = Boolean(document.activeElement?.closest?.(".ask"));
  const keep = () => {
    const el = inThread && $(`#ask-${m.id}`);
    if (el) (el.tabIndex = -1), el.focus({ preventScroll: true });
  };
  a.answer = yes ? a.approve : a.reject;
  a.at = now();
  a.state = "sending";
  rerenderMsg(m);
  refreshPanel();
  keep();
  setTimeout(() => {
    a.state = yes ? "answered" : "declined";
    if (yes) {
      reqs.push({ n: reqs.length + 1, title: a.records.replace(/^.*“(.*)”$/, "$1"), status: "proposed", by: "you", date: "today" });
      a.req = reqs.length;
    }
    rerenderMsg(m);
    renderHead();
    refreshPanel();
    keep();
  }, 650);
}

// ── the composer ─────────────────────────────────────────────────────────────────────────────
function renderComposer() {
  const c = current();
  const offline = S.link === "offline" || S.unread;
  $("#composer").innerHTML = `
    <div class="box">
      <label for="say" class="sr-only">Message ${AGENT}</label>
      <textarea id="say" rows="1" aria-describedby="hint" placeholder="${c.room ? `Write to the room · ${AGENT} answers a message that mentions @${AGENT}` : `Write to ${AGENT} about the product`}"></textarea>
      <div class="boxRow">
        <button type="button" class="btn icon quiet" aria-label="Attach files">${icon("paperclip")}</button>
        <span class="hint" id="hint"${offline ? ' data-tone="alarm"' : ""}>${offline ? "Offline: what you send waits here and goes when the conversation is back." : "Enter sends · Shift+Enter starts a new line · drop files here"}</span>
        <button type="submit" class="btn icon primary send" aria-label="Send">${icon("send")}</button>
      </div>
    </div>`;
  const box = $("#say");
  box.value = S.draft;
  size(box);
}
function size(box) {
  box.style.height = "";
  box.style.height = `${Math.min(220, box.scrollHeight)}px`;
}

// ── the panel ────────────────────────────────────────────────────────────────────────────────
function reqItem(r, inYou) {
  const conf = S.confirm && S.confirm.n === r.n ? S.confirm : null;
  const said = S.said[r.n];
  const settle = r.status === "proposed" || r.status === "observed";
  let acts = "";
  if (conf?.kind === "accept")
    acts = `<div class="confirm" role="group" aria-labelledby="c-${r.n}"><p id="c-${r.n}"><b>Accept requirement ${r.n}?</b> <span class="why">The factory defends an accepted requirement from then on.</span></p><div class="confirmRow"><button type="button" class="btn sm primary" data-act="accept-do" data-n="${r.n}">Accept requirement ${r.n}</button><button type="button" class="btn sm quiet" data-act="cancel">Cancel</button></div></div>`;
  else if (conf?.kind === "drop")
    acts = `<form class="confirm" data-form="drop" data-n="${r.n}" aria-labelledby="c-${r.n}"><p id="c-${r.n}"><b>Drop requirement ${r.n}?</b> <span class="why">It stays in the record as dropped, with your reason.</span></p>
      <div class="field"><label for="why-${r.n}">Why (kept with it)</label><input class="input" id="why-${r.n}" name="why" maxlength="300" value="${esc(conf.why ?? "")}" autocomplete="off"></div>
      <div class="confirmRow"><button type="submit" class="btn sm armed"${(conf.why ?? "").trim() ? "" : " disabled"}>Drop requirement ${r.n}</button><button type="button" class="btn sm quiet" data-act="cancel">Cancel</button></div></form>`;
  else if (conf?.kind === "breakdown")
    acts = `<div class="confirm" role="group" aria-labelledby="c-${r.n}"><p id="c-${r.n}"><b>File the units of work for requirement ${r.n} onto the board?</b> <span class="why">They land in Backlog; nothing starts until a card is put in the queue.</span></p><div class="confirmRow"><button type="button" class="btn sm primary" data-act="breakdown-do" data-n="${r.n}">File them onto the board</button><button type="button" class="btn sm quiet" data-act="cancel">Cancel</button></div></div>`;
  else if (said?.busy) acts = "";
  else if (settle)
    acts = `<div class="itemActs"><button type="button" class="btn sm primary" data-act="accept-ask" data-n="${r.n}">${r.status === "observed" ? "It is intended: accept" : "Accept"}</button><button type="button" class="btn sm quiet" data-act="drop-ask" data-n="${r.n}">Drop…</button><button type="button" class="btn sm quiet push" data-act="ask-about" data-n="${r.n}">Ask ${AGENT}</button></div>`;
  else if (r.status === "accepted")
    acts = `<div class="itemActs"><button type="button" class="btn sm" data-act="breakdown-ask" data-n="${r.n}">Break down…</button><button type="button" class="btn sm quiet push" data-act="ask-about" data-n="${r.n}">Ask ${AGENT}</button></div>`;
  const kind = r.status === "observed" ? "read from the code" : r.status;
  return `<li class="item" id="${inYou ? "you-" : ""}req-${r.n}">
    <div class="itemTop">${inYou ? '<i class="dot" data-tone="alarm" aria-hidden="true"></i>' : ""}<span class="no">Requirement ${r.n}</span><span class="state" data-status="${r.status}">${kind}</span><span class="wait">${r.by && r.by !== "you" ? `${esc(r.by)} · ` : r.by === "you" ? "you · " : ""}${esc(r.date)}</span></div>
    <p class="itemTitle">${esc(r.title)}</p>
    ${r.fromCode ? '<p class="itemSub">Nobody asked for this; it describes what the code does. It is not a promise until someone accepts it.</p>' : ""}
    ${r.question && !inYou ? `<p class="itemSub">Open question: ${esc(r.question)}</p>` : ""}
    ${said ? `<p class="said" role="status" data-ok="${said.ok}">${said.busy ? '<span class="spinner" style="display:inline-block;vertical-align:-1px;margin-right:6px" aria-hidden="true"></span>' : ""}${esc(said.text)}</p>` : ""}
    ${acts}
  </li>`;
}

function panelYou() {
  if (S.agendaUnread)
    return `<div class="note" data-tone="alarm" role="status">${icon("alert")}<div><p><b>What waits for you could not be read.</b> ${esc(S.agendaUnread)}</p><button type="button" class="btn sm" data-act="reread">${icon("refresh", 14)}Read it again</button></div></div>`;
  const w = waiting();
  const askItems = w.asks
    .map(
      ({ conv, m }) => `<li class="item">
      <div class="itemTop"><i class="dot" data-tone="alarm" aria-hidden="true"></i><span class="no">A drafted requirement</span><span>in ${esc(S.convs.find((c) => c.id === conv)?.title ?? "")}</span><span class="wait">${esc(m.time)}</span></div>
      <p class="itemTitle">${esc(m.ask.records.replace(/^.*“(.*)”$/, "$1"))}</p>
      <p class="itemSub">It lands as proposed; nothing is built until somebody accepts it.</p>
      <div class="itemActs">${
        m.ask.state === "sending"
          ? `<p class="said" role="status"><span class="spinner" style="display:inline-block;vertical-align:-1px;margin-right:6px" aria-hidden="true"></span>Your answer: ${esc(m.ask.answer)}, sending…</p>`
          : `<button type="button" class="btn sm primary" data-act="answer" data-yes="1" data-id="${m.id}">${esc(m.ask.approve)}</button><button type="button" class="btn sm" data-act="answer" data-yes="0" data-id="${m.id}">${esc(m.ask.reject)}</button><button type="button" class="btn sm quiet push" data-act="go-ask" data-conv="${conv}">Go to the message</button>`
      }</div>
    </li>`,
    )
    .join("");
  const settled = Object.keys(S.said)
    .map(Number)
    .filter((n) => !w.settle.some((r) => r.n === n))
    .map((n) => reqs.find((r) => r.n === n));
  const agendaItems = w.agenda
    .map(
      (a) => `<li class="item"><div class="itemTop"><i class="dot" data-tone="alarm" aria-hidden="true"></i><span class="no">${esc(a.kind)}</span><span>${esc(a.where)}</span><span class="wait">${esc(a.when)}</span></div>
      <p class="itemTitle">${esc(a.what)}</p>
      <div class="itemActs"><button type="button" class="btn sm" data-act="answer-in" data-conv="${a.conv}" data-text="${esc(a.text)}">${esc(a.open)}</button></div></li>`,
    )
    .join("");
  return `
    <p class="about">What ${AGENT} is waiting for from you: a decision, an answer, a “did it work?”. Each one opens where it is answered: the conversation or the card.</p>
    ${w.asks.length ? `<h3 class="secHead">Proposals to confirm <span>${w.asks.length}</span></h3><ul class="items">${askItems}</ul>` : ""}
    <h3 class="secHead">${AGENT} is waiting for <span>${w.agenda.length}</span></h3>
    ${w.agenda.length ? `<ul class="items">${agendaItems}</ul>` : '<p class="note">Nothing is waiting on you here.</p>'}
    <h3 class="secHead">Requirements to settle <span>${w.settle.length}</span></h3>
    ${w.settle.length || settled.length ? `<ul class="items">${[...w.settle, ...settled].map((r) => reqItem(r, true)).join("")}</ul>` : '<p class="note">No requirement waits to be accepted or dropped.</p>'}`;
}

function panelReqs() {
  return `
    <div class="status" role="note">On the product itself: <b>${reqs.length} requirements</b> written down, <b>${reqs.filter((r) => r.status === "accepted").length}</b> counting as a promise.</div>
    <div class="panelFoot"><span>Valid today, newest last. Dropped and replaced ones are on the requirements page.</span></div>
    <a class="btn sm" href="https://github.com/BeeverForge/beeverforge-panel/issues/224" style="align-self:flex-start">${icon("reqs", 14)}Open the requirements page</a>
    <ul class="items">${reqs.filter((r) => r.status !== "dropped" || S.said[r.n]).map((r) => reqItem(r, false)).join("")}</ul>`;
}

function panelCards() {
  return `
    <p class="about">The cards on harbour-ledger's board, where each one is, and the one being built.</p>
    <div class="confirmRow"><button type="button" class="btn sm" data-act="noop">Triage the board</button><a class="btn sm quiet" href="#">${icon("board", 14)}Open the board</a></div>
    <ul class="rows">${CARDS.map(
      (c) => `<li class="row">${icon("board", 14)}<span><b>#${c.ref} ${esc(c.title)}</b><small>${esc(c.column)}${c.building ? ' · <span class="run">being built</span>' : ""}</small></span><button type="button" class="btn sm quiet" data-act="noop" aria-label="Open card #${c.ref}">Open</button></li>`,
    ).join("")}</ul>`;
}

function panelDocs() {
  return `
    <p class="about">The files in the product's context repository that ${AGENT} reads and answers from, for everyone who talks to it.</p>
    <input class="findBox" type="search" placeholder="Search the documents" aria-label="Search the documents">
    ${DOCS.map(
      (f) => `<h3 class="secHead">${f.folder || "The repository's root"} <span>${f.items.length}</span></h3><ul class="rows">${f.items
        .map(
          (d) =>
            `<li class="row"${d.unread ? " data-unread" : ""}>${icon(d.unread ? "alert" : "file", 14)}<span><b>${esc(d.title)}</b><small>${esc(d.path)} · ${esc(d.type)}</small>${d.unread ? `<small>Could not be read: ${esc(d.unread)}</small>` : ""}</span><span class="confirmRow"><button type="button" class="btn sm quiet" data-act="prefill" data-text="About ${esc(d.path)}: ">Ask</button><button type="button" class="btn sm quiet" aria-label="Download ${esc(d.path)}" data-act="noop">Download</button></span></li>`,
        )
        .join("")}</ul>`,
    ).join("")}`;
}

function panelSystem() {
  const row = (t, lines) => `<li class="row">${icon("system", 14)}<span><b>${t}</b>${lines.map((l) => `<small>${l}</small>`).join("")}</span><span></span></li>`;
  return `
    <p class="about">The system ${AGENT} knows, as the factory derived it from harbour-ledger's code.</p>
    <h3 class="secHead">What could not be derived</h3><p class="note">Nothing was left underived.</p>
    <h3 class="secHead">Components <span>3</span></h3>
    <ul class="rows">${row("ledger-api", ["service · harbour-ledger", "depends on: ledger-db"])}${row("ledger-web", ["web · harbour-ledger", "depends on: ledger-api"])}${row("ledger-db", ["database · postgres"])}</ul>
    <h3 class="secHead">HTTP APIs <span>1</span></h3>
    <ul class="rows">${row("Ledger API", ["ledger-api · 1.4", "GET /exports/weekly · the week's reconciled lines", "POST /invoices · book a supplier invoice", "GET /reports/aged-debt · open invoices by age", "called by: ledger-web"])}</ul>
    <h3 class="secHead">Databases <span>1</span></h3>
    <ul class="rows">${row("ledger-db", ["postgres · alembic", "owned by: ledger-api", "tables: invoices, suppliers, journal_entries, periods"])}</ul>`;
}

const PANEL_VIEWS = {
  you: { title: "For you", body: panelYou },
  reqs: { title: "Requirements", body: panelReqs },
  cards: { title: "Cards", body: panelCards },
  docs: { title: "Documents", body: panelDocs },
  system: { title: "System", body: panelSystem },
};

function renderPanel() {
  const panel = $("#panel");
  panel.hidden = !S.panel;
  if (!S.panel) {
    $("#panelIn").innerHTML = "";
    drawer();
    return;
  }
  const v = PANEL_VIEWS[S.panel];
  $("#panelIn").innerHTML = `
    <div class="panelHead">
      <button type="button" class="btn icon quiet back" data-act="panel-close" aria-label="Back to the conversation">${icon("arrowLeft")}</button>
      <h2 id="panel-title" tabindex="-1">${v.title}</h2>
      <button type="button" class="btn icon quiet close" data-act="panel-close" aria-label="Close the panel">${icon("close")}</button>
    </div>
    <div class="panelBody">${v.body()}</div>`;
  setWidth(S.panelW);
  drawer();
}
/** The panel's body again, keeping where it was scrolled and what had focus. */
function refreshPanel() {
  if (!S.panel) return;
  const body = $(".panelBody");
  const top = body?.scrollTop ?? 0;
  const focused = document.activeElement?.closest("#panel") ? document.activeElement : null;
  const key = focused && (focused.id || (focused.dataset.act ? `[data-act="${focused.dataset.act}"][data-n="${focused.dataset.n ?? ""}"]` : ""));
  body.innerHTML = PANEL_VIEWS[S.panel].body();
  body.scrollTop = top;
  if (key) (key.startsWith("[") ? $(key, body) : document.getElementById(key))?.focus({ preventScroll: true });
}
function openPanel(name, opener) {
  if (S.panel === name) return closePanel();
  if (!wideMq.matches && S.rail) S.rail = false, renderRail();
  S.panel = name;
  S.opener = opener ?? null;
  renderPanel();
  renderHead();
  $("#panel-title")?.focus({ preventScroll: true });
}
function closePanel() {
  const was = S.panel;
  S.panel = null;
  S.confirm = null;
  renderPanel();
  renderHead();
  $(`[data-panel="${was}"]`)?.focus();
}

// ── resizing the panel: a pointer on its edge, or the arrow keys on it ──────────────────────
const MIN_W = 320;
function maxW() {
  const room = $("#room").clientWidth;
  const rail = S.rail && wideMq.matches ? $("#rail").offsetWidth : 0;
  return Math.max(MIN_W, Math.min(720, room - rail - 420));
}
function setWidth(w) {
  const max = maxW();
  S.panelW = Math.round(Math.max(MIN_W, Math.min(max, w)));
  document.documentElement.style.setProperty("--panel-w", `${S.panelW}px`);
  const h = $("#handle");
  h.setAttribute("aria-valuemin", MIN_W);
  h.setAttribute("aria-valuemax", max);
  h.setAttribute("aria-valuenow", S.panelW);
  h.setAttribute("aria-valuetext", `The panel is ${S.panelW} pixels wide`);
}
function wireHandle() {
  const h = $("#handle");
  let start = null;
  h.addEventListener("pointerdown", (e) => {
    h.setPointerCapture(e.pointerId);
    start = { x: e.clientX, w: S.panelW };
    h.dataset.dragging = "";
  });
  h.addEventListener("pointermove", (e) => start && setWidth(start.w + (start.x - e.clientX)));
  const end = () => {
    start = null;
    delete h.dataset.dragging;
  };
  h.addEventListener("pointerup", end);
  h.addEventListener("pointercancel", end);
  h.addEventListener("dblclick", () => setWidth(440));
  h.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 64 : 16;
    const by = { ArrowLeft: step, ArrowUp: step, ArrowRight: -step, ArrowDown: -step }[e.key];
    if (by) setWidth(S.panelW + by);
    else if (e.key === "Home") setWidth(MIN_W);
    else if (e.key === "End") setWidth(maxW());
    else if (e.key === "Enter") setWidth(440);
    else return;
    e.preventDefault();
  });
}

// ── what the person does ─────────────────────────────────────────────────────────────────────
function openConv(id) {
  if (S.conv === id) {
    if (!wideMq.matches) S.rail = false, renderRail(), renderHead();
    return;
  }
  S.draftOf ??= {};
  S.draftOf[S.conv] = $("#say")?.value ?? "";
  S.conv = id;
  S.draft = S.draftOf[id] ?? "";
  S.menu = null;
  S.confirm = null;
  if (!wideMq.matches) S.rail = false;
  render();
  toEnd(false);
  $("#say").focus();
}
function prefill(text) {
  if (phoneMq.matches && S.panel) closePanel();
  const box = $("#say");
  box.value = box.value.trim() ? `${box.value.replace(/\s+$/, "")}\n${text}` : text;
  size(box);
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

document.addEventListener("click", (e) => {
  const p = e.target.closest("[data-panel]");
  if (p) return openPanel(p.dataset.panel, p);
  const t = e.target.closest("[data-act]");
  if (!t) {
    if (S.menu && !e.target.closest(".menu")) (S.menu = null), renderRail();
    return;
  }
  const { act, id, n } = t.dataset;
  const num = Number(n);
  switch (act) {
    case "rail-toggle":
      S.rail = !S.rail;
      renderRail();
      renderHead();
      if (S.panel) setWidth(S.panelW);
      if (S.rail) $(".convOpen[aria-current]")?.focus();
      else $('[data-act="rail-toggle"]')?.focus();
      break;
    case "open-conv":
      openConv(id);
      break;
    case "new": {
      const nid = mint();
      S.convs.splice(1, 0, { id: nid, title: "New conversation", last: "Nothing said yet", when: "now" });
      S.threads[nid] = [];
      openConv(nid);
      break;
    }
    case "conv-menu":
      S.menu = S.menu === id ? null : id;
      S.confirm = null;
      renderRail();
      if (S.menu) $(`#menu-${id} button`)?.focus();
      break;
    case "rename":
      S.menu = null;
      S.confirm = { kind: "rename", id };
      renderRail();
      $(`#rename-${id}`)?.select();
      break;
    case "delete-ask":
      S.menu = null;
      S.confirm = { kind: "delete", id };
      renderRail();
      $(`[data-act="delete-do"][data-id="${id}"]`)?.focus();
      break;
    case "delete-do": {
      const c = S.convs.find((x) => x.id === id);
      c.gone = true;
      S.confirm = null;
      if (S.conv === id) S.conv = "close";
      render();
      setTimeout(() => {
        S.convs = S.convs.filter((x) => x !== c);
        renderRail();
      }, 4000);
      break;
    }
    case "cancel": {
      const was = S.confirm;
      S.confirm = null;
      if (was?.kind === "delete" || was?.kind === "rename") renderRail(), $(`[data-act="conv-menu"][data-id="${was.id}"]`)?.focus();
      else refreshPanel(), $(`[data-act="${was?.kind}-ask"][data-n="${was?.n}"]`)?.focus();
      break;
    }
    case "answer":
      answer(id, t.dataset.yes === "1");
      break;
    case "go-ask":
      if (S.conv !== t.dataset.conv) openConv(t.dataset.conv);
      if (phoneMq.matches) closePanel();
      goToAsk();
      break;
    case "expand": {
      const m = thread().find((x) => x.id === id);
      if (S.expanded.has(id)) S.expanded.delete(id);
      else S.expanded.add(id);
      rerenderMsg(m);
      const el = document.getElementById(id);
      if (!S.expanded.has(id)) el.scrollIntoView({ block: "nearest" });
      $('[data-act="expand"]', el)?.focus({ preventScroll: true });
      break;
    }
    case "prefill":
      prefill(t.dataset.text);
      break;
    case "answer-in":
      if (S.conv !== t.dataset.conv) openConv(t.dataset.conv);
      prefill(t.dataset.text);
      break;
    case "ask-about": {
      const r = reqs.find((x) => x.n === num);
      prefill(`About requirement ${r.n} (${r.title}): `);
      break;
    }
    case "open-req":
      e.preventDefault();
      if (S.panel !== "reqs") openPanel("reqs", t);
      document.getElementById(`req-${n}`)?.scrollIntoView({ block: "center" });
      document.getElementById(`req-${n}`)?.setAttribute("data-flash", "");
      break;
    case "accept-ask":
    case "drop-ask":
    case "breakdown-ask":
      S.confirm = { kind: act.replace("-ask", ""), n: num, why: "" };
      refreshPanel();
      (act === "drop-ask" ? $(`#why-${num}`) : $(`[data-act="${act.replace("-ask", "-do")}"][data-n="${num}"]`))?.focus();
      break;
    case "accept-do":
    case "breakdown-do": {
      S.confirm = null;
      const r = reqs.find((x) => x.n === num);
      const accept = act === "accept-do";
      S.said[num] = { ok: true, busy: true, text: accept ? `Accepting requirement ${num}…` : "Filing the units of work…" };
      refreshPanel();
      setTimeout(() => {
        if (accept) r.status = "accepted";
        S.said[num] = { ok: true, text: accept ? `Requirement ${num} is accepted. The factory defends it from now on.` : "Filed onto the board, in Backlog: 2 cards." };
        refreshPanel();
        renderHead();
      }, 500);
      break;
    }
    case "resend": {
      const m = thread().find((x) => x.id === id);
      m.state = "sending";
      m.file = "";
      rerenderMsg(m);
      setTimeout(() => ((m.state = "received"), rerenderMsg(m)), 350);
      break;
    }
    case "edit": {
      const m = thread().find((x) => x.id === id);
      prefill(m.text);
      break;
    }
    case "reconnect":
    case "reread":
      S.link = "live";
      S.unread = "";
      S.agendaUnread = "";
      S.loading = true;
      $(".live").innerHTML = '<i class="dot" data-tone="ok" aria-hidden="true"></i><b>live</b>';
      render();
      setTimeout(() => {
        S.loading = false;
        for (const m of thread()) if (m.state === "waits") m.state = "received";
        renderThread();
        renderComposer();
        toEnd(false);
      }, 700);
      break;
    case "panel-close":
      closePanel();
      break;
  }
});

document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "composer") {
    const box = $("#say");
    send(box.value);
    box.value = "";
    S.draft = "";
    size(box);
    return;
  }
  if (e.target.dataset.form === "drop") {
    const n = Number(e.target.dataset.n);
    const why = e.target.why.value.trim();
    if (!why) return;
    S.confirm = null;
    S.said[n] = { ok: true, busy: true, text: `Dropping requirement ${n}…` };
    refreshPanel();
    setTimeout(() => {
      reqs.find((r) => r.n === n).status = "dropped";
      S.said[n] = { ok: true, text: `Requirement ${n} is dropped. Your reason is kept with it.` };
      refreshPanel();
      renderHead();
    }, 500);
  }
});

document.addEventListener("input", (e) => {
  if (e.target.id === "say") size(e.target);
  if (e.target.name === "why" && S.confirm) {
    S.confirm.why = e.target.value;
    const b = e.target.form.querySelector('[type="submit"]');
    b.disabled = !e.target.value.trim();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.target.id === "say" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("#composer").requestSubmit();
    return;
  }
  if (e.target.dataset?.rename && (e.key === "Enter" || e.key === "Escape")) {
    const c = S.convs.find((x) => x.id === e.target.dataset.rename);
    if (e.key === "Enter" && e.target.value.trim()) c.title = e.target.value.trim();
    S.confirm = null;
    renderRail();
    renderHead();
    $(`[data-act="conv-menu"][data-id="${c.id}"]`)?.focus();
    e.preventDefault();
    return;
  }
  if (e.key !== "Escape") return;
  // Escape closes the nearest thing that was opened, and gives focus back to what opened it.
  if (S.menu) {
    const id = S.menu;
    S.menu = null;
    renderRail();
    $(`[data-act="conv-menu"][data-id="${id}"]`)?.focus();
  } else if (S.confirm) {
    $('[data-act="cancel"]')?.click();
  } else if (S.rail && !wideMq.matches) {
    S.rail = false;
    renderRail();
    renderHead();
    $('[data-act="rail-toggle"]')?.focus();
  } else if (S.panel) closePanel();
  else return;
  e.preventDefault();
});

$("#scrim").addEventListener("click", () => {
  S.rail = false;
  renderRail();
  renderHead();
});

// ── the top bar's icons, and the theme ───────────────────────────────────────────────────────
for (const el of $$("[data-icon]")) el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon, el.classList.contains("pagesBtn") ? 14 : 15));
$(".pagesBtn").insertAdjacentHTML("beforeend", icon("chevronDown", 13));
function themeLabel() {
  const light = document.documentElement.dataset.theme === "light";
  $("#theme").setAttribute("aria-label", light ? "Switch to the dark theme" : "Switch to the light theme");
  $("#theme").title = $("#theme").getAttribute("aria-label");
}
$("#theme").addEventListener("click", () => {
  const light = document.documentElement.dataset.theme !== "light";
  if (light) document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
  try {
    localStorage.setItem("bf_proto_theme", light ? "light" : "dark");
  } catch {
    // a browser that refuses storage keeps the default
  }
  themeLabel();
});

// ── the screens and states the prototype offers (its own controls, not part of the design) ───
const SCENARIOS = [
  ["thread", "The conversation in focus"],
  ["streaming", "An answer streaming in"],
  ["long", "A long answer, opened"],
  ["you", "Panel: For you"],
  ["reqs", "Panel: Requirements, resized, dropping one"],
  ["conversations", "Conversations, deleting one"],
  ["empty", "Empty: a new conversation"],
  ["loading", "Loading"],
  ["failed", "Failed: offline and unread"],
  ["refused", "Refused"],
];
function renderProto() {
  const nav = $("#protoNav");
  const theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
  nav.innerHTML = `<p>Prototype controls, not part of the design. Each link opens a screen in a known state.</p>${SCENARIOS.map(([s, label]) => `<a href="?s=${s}&theme=${theme}" aria-current="${s === S.scenario}">${label}</a>`).join("")}`;
  const b = $("#proto > button");
  b.onclick = () => {
    nav.hidden = !nav.hidden;
    b.setAttribute("aria-expanded", String(!nav.hidden));
  };
}

function render() {
  renderRail();
  renderHead();
  renderThread();
  renderComposer();
  renderPanel();
}

function scenario() {
  const s = S.scenario;
  const wide = innerWidth >= 1000;
  if (s === "conversations") {
    S.rail = true;
    S.confirm = { kind: "delete", id: "suppliers" };
  }
  if (s === "you") S.panel = "you";
  if (s === "reqs") {
    S.panel = "reqs";
    S.panelW = innerWidth >= 1280 ? 560 : 440;
    S.confirm = { kind: "drop", n: 4, why: "Finance ages debt in 45-day steps; the 30-day buckets are an accident." };
  }
  if (s === "empty") {
    S.convs.splice(1, 0, { id: "new", title: "New conversation", last: "Nothing said yet", when: "now" });
    S.conv = "new";
  }
  if (s === "loading") {
    S.conv = "suppliers";
    S.loading = true;
  }
  if (s === "failed") {
    S.link = "offline";
    S.unread = "The server answered 502 Bad Gateway: the product role's engine did not answer in time.";
    S.threads.close = [{ id: "w1", who: "me", time: now(), state: "waits", text: "Is the duplicate check part of the November release?" }];
    if (wide) {
      S.panel = "you";
      S.agendaUnread = "The server answered 502 Bad Gateway.";
    }
  }
  if (s === "refused") {
    const t = thread();
    const a4 = t.find((m) => m.id === "a4");
    a4.ask = { ...a4.ask, state: "refused", answer: "Confirm and record", at: "09:14", said: "that proposal changed or was already answered - nothing was recorded" };
    t.push({ id: "m6", who: "me", time: "09:16", state: "refused", text: "Here is the close pack finance uses, for the steps.", file: "quarterly-close-pack.pdf · 24 MB", why: "this conversation takes files up to 10 MB" });
  }
  if (s === "streaming") {
    const t = thread();
    const a4 = t.find((m) => m.id === "a4");
    a4.ask = { ...a4.ask, state: "answered", answer: "Confirm and record", at: "09:14", req: 6 };
    reqs.push({ n: 6, title: DUP, status: "proposed", by: "you", date: "today" });
    t.push({ id: "m5", who: "me", time: "09:18", state: "received", text: "Can the duplicate check also cover credit notes?\nWe had one booked twice last year." });
  }
  if (s === "long") S.expanded.add("a3");
}

function start() {
  scenario();
  render();
  renderProto();
  themeLabel();
  wireHandle();
  threadEl().addEventListener("scroll", onScroll, { passive: true });
  $("#toEnd").addEventListener("click", () => {
    atEnd = true;
    toEnd(true);
    $("#toEnd").hidden = true;
  });
  $("#toAsk").addEventListener("click", goToAsk);
  toEnd(false);
  const frozen = q.get("freeze") === "1";
  if (S.scenario === "streaming") {
    // Frozen for a screenshot: on a phone, the role's stage before its first words; wider, the
    // words coming in while the reader has scrolled up a little, and a half-written reply below.
    const phone = phoneMq.matches;
    S.draft = "And debit notes? They come from the same suppliers";
    renderComposer();
    stream({ text: CREDIT }, phone ? 0 : 0.62, frozen);
    if (frozen && !phone) {
      const el = threadEl();
      el.scrollTop = el.scrollHeight - el.clientHeight - 110;
      atEnd = false;
      showToEnd();
    }
  }
  if (S.scenario === "long") document.getElementById("a3")?.scrollIntoView({ block: "start" });
  if (S.scenario === "reqs") document.getElementById("req-4")?.scrollIntoView({ block: "nearest" });
  if (S.scenario === "failed") $(".live").innerHTML = '<i class="dot" data-tone="alarm" aria-hidden="true"></i><b>reconnecting</b>';
  wideMq.addEventListener("change", () => {
    S.rail = wideMq.matches;
    render();
  });
  phoneMq.addEventListener("change", drawer);
  addEventListener("resize", () => S.panel && setWidth(S.panelW));
  document.fonts.ready.then(() => (document.documentElement.dataset.ready = "1"));
}
start();
