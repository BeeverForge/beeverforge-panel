// The conversation with the product role (`/api/product/stream`): one socket, re-subscribed as the
// person moves between the project's room and their own conversations. Sent messages show at once
// and are confirmed by the server's `ack`; what waits for a yes arrives as `staged`.
import { useCallback, useEffect, useRef, useState } from "react";
import { ensureVisitor, refusedOnSocket } from "../api/http";
import { askGate, backoff, type Ended, endedOf, HEALTHY_AFTER_MS, MAX_ATTEMPTS, PRODUCT_READ } from "./gate";
import { useLive } from "./status";
import { type LineRef, standsOn } from "./asked";
import { conversationKey, holdUnsent, settleUnsent, unsentIn } from "./unsent";

export interface Turn {
  id: string;
  who: "person" | "agent";
  speaker: string;
  text: string;
  ts: string;
  mine: boolean;
  /** Shown before the server confirmed it. */
  sending?: boolean;
  refused?: string;
  /** What the server said when it took the message in (`ack`). */
  receipt?: string;
  /** `url` is a picture drawn from memory, for a file this page sent. */
  attachments?: { id?: string; name?: string; type?: string; size?: number; url?: string; gone?: boolean }[];
  /** Drawn by this page, not read from the conversation: what a click on a proposal came to. */
  local?: boolean;
  /** The click it answers (`message_id`): the history's reply to it replaces this one. */
  answers?: string;
  /** A word above the text, such as "Refused". */
  label?: string;
  /** The message a recorded reply answers (`in_reply_to`), "" when it answers none. */
  inReplyTo?: string;
  /** Not sent yet, or sent on a connection that dropped before the server confirmed it: it goes, under
   *  the same id, when the conversation is back. */
  waits?: boolean;
  /** The proposal this reply asked the person about (`options.token`), and the server's sentence for an
   *  answer typed instead of clicked. */
  asks?: string;
  typed?: string;
  /** The titles of the proposals written whole in this reply (`folds`). */
  proposes?: string[];
  /** What a click came to, on the line this page drew for it, and the button that was pressed. */
  outcome?: Outcome;
  pressed?: string;
  /** The proposal that click answered, and the line that asked about it, where one is known. */
  token?: string;
  on?: LineRef;
  /** The person read this answer as it was being written: it stays open, however long it is. */
  watched?: boolean;
}

/** `unknown`: nobody could say whether the answer was recorded. */
export type Outcome = "recorded" | "declined" | "refused" | "unknown";

export interface Staged {
  token: string;
  approve: string;
  reject: string;
  /** The requirement it would write down, where it is one. */
  proposal?: { title?: string } | null;
  /** The card it is about. The core names none yet (`contract/events.schema.json`); with one, who may answer is
   *  asked of that card where the answer depends on it (#335). */
  card?: string;
}

export interface Presence {
  state: "idle" | "thinking" | "answering" | "offline" | "connecting";
  ahead: number;
  stage?: string | null;
}

/** Who reads the conversation the server opened, in its own word (`subscribed`): the reader alone, or
 *  the project. "" until it has said, whatever the page asked for. */
export type Readers = "" | "own" | "project";

/** The answer the role is writing now, as far as the server has told it (`reply_partial`). */
export interface Writing {
  /** The message it answers: the `in_reply_to` its `reply` will carry. */
  turn: string;
  /** What it has written so far, WHOLE: each frame replaces the last, so one lost costs nothing. */
  text: string;
}

const mint = () => {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
};

/** What each reply that landed on this page asked about, by the message it answers: the history that
 *  replaces it carries no `options`, so without this the ask would leave its reply at a reconnect. */
const asked = new Map<string, { asks: string; typed: string }>();

/** The messages this page sent, by id. In the room the core cannot say whose a visitor's line is, and
 *  this page can, for as long as it is open. */
const sentHere = new Set<string>();

function askOf(m: Record<string, unknown>): Pick<Turn, "asks" | "typed"> {
  const reply = String(m.in_reply_to ?? "");
  const options = m.options as { token?: unknown; typed?: unknown } | null | undefined;
  if (!options?.token) return (reply && asked.get(reply)) || {};
  const ask = { asks: String(options.token), typed: String(options.typed ?? "") };
  if (reply) asked.set(reply, ask);
  return ask;
}

const titles = (m: Record<string, unknown>) => (Array.isArray(m.folds) ? m.folds.map((f: { title?: unknown }) => String(f?.title ?? "")).filter(Boolean) : []);

/** `own`: the conversation is the reader's alone, so what a person said in it is theirs. */
function fromTurn(t: Record<string, unknown>, own: boolean): Turn {
  const agent = t.role === "agent" || t.role === "assistant";
  return {
    // A turn with no id is told by its time, author and words, so the same one read twice is one.
    id: String(t.id || `${String(t.ts ?? "")}|${String(t.actor ?? "")}|${String(t.text ?? "")}`),
    who: agent ? "agent" : "person",
    speaker: String(t.actor ?? ""),
    text: String(t.text ?? ""),
    ts: String(t.ts ?? ""),
    mine: Boolean(t.mine) || (!agent && (own || sentHere.has(String(t.id ?? "")))),
    attachments: (t.attachments as Turn["attachments"]) ?? undefined,
    inReplyTo: String(t.in_reply_to ?? ""),
    ...(agent ? { ...askOf(t), proposes: titles(t) } : {}),
  };
}

const when = (t: Turn) => {
  const at = Date.parse(t.ts);
  return Number.isNaN(at) ? Infinity : at;
};

/** The history, with what this page drew itself put back where it happened in time: a note said
 *  after a reply stays after it, not before, and one said before a later exchange stays before. */
function inTime(history: Turn[], kept: Turn[]) {
  const out = [...history];
  for (const t of kept) {
    const at = when(t);
    const i = out.findIndex((x) => when(x) > at);
    out.splice(i < 0 ? out.length : i, 0, t);
  }
  return out;
}

/** One conversation: the component that calls this is keyed by it, so another conversation is a
 *  fresh hook (and socket) rather than this one emptied. */
export function useProductConversation(project: string, room: boolean, session: string) {
  const key = conversationKey(project, room, session);
  // What was sent here before the person went to another conversation, and still waits, is drawn at once.
  const [turns, setTurns] = useState<Turn[]>(() => unsentIn(key).map((m) => ({ ...m.turn, waits: true })));
  const [staged, setStaged] = useState<Staged | null>(null);
  const [presence, setPresence] = useState<Presence>({ state: "connecting", ahead: 0 });
  // KEPT APART FROM THE LINES: it is no line of the conversation until its `reply` lands, and that
  // frame, never this text, is the answer. A connection that drops leaves what was read on screen.
  const [writing, setWriting] = useState<Writing | null>(null);
  const [earlier, setEarlier] = useState("");
  const [ready, setReady] = useState(false);
  const [refusal, setRefusal] = useState("");
  // Kept through a dropped connection: it is still what was said of the lines on screen.
  const [readers, setReaders] = useState<Readers>("");
  const ws = useRef<WebSocket | null>(null);
  // Whether what is said goes now: the conversation is open, and is the one the person writes in.
  const subscribed = useRef(false);
  // It was and is not, or could not be opened: what is sent now waits, and says so.
  // Not while it is being opened for the first time, which takes a moment and is no failure.
  const lost = useRef(false);
  const reopen = useRef((_anew?: boolean) => {});
  // The text being written, as the last frame left it: read as its `reply` lands.
  const beingWritten = useRef<Writing | null>(null);
  useEffect(() => {
    beingWritten.current = writing;
  }, [writing]);

  useEffect(() => {
    let tries = 0;
    let timer: number | undefined;
    let stopped = false;
    let ended: Ended | null = null;
    // The attempts start over only once a connection has stayed up for HEALTHY_AFTER_MS, never on a
    // frame: every reopen is answered with `history`, so a server that ends the socket right after
    // it would otherwise never run out of attempts.
    let healthy: number | undefined;
    // WHOSE THE LINES ARE WHERE NOBODY SIGNED IN. The core marks a line `mine` by the person's name, so a
    // visitor, who has none, had their own words handed back as another's. It hands a private
    // conversation to the one it belongs to and to nobody else (`api/product_chat.py::may_receive`), so
    // a person's line there is the reader's. Read off its word for what it opened (`private`), never off
    // what the page asked for: asked for one's own by a browser with no key, the core opens the room.
    let own = false;
    subscribed.current = false;
    lost.current = false;
    const allWait = () => {
      lost.current = true;
      const waiting = new Set(unsentIn(key).map((u) => u.turn.id));
      if (waiting.size) setTurns((t) => t.map((x) => (waiting.has(x.id) ? { ...x, waits: true } : x)));
    };
    const subscribe = () => {
      const sock = ws.current;
      if (!sock || sock.readyState !== WebSocket.OPEN || !project) return;
      sock.send(JSON.stringify({ kind: "subscribe", project, room, ...(room ? {} : { session }) }));
    };
    const open = () => {
      if (stopped) return;
      // A cookie that ran out or was cleared while the page was open is made again, so a browser the
      // server still cannot tell from another is one that keeps none.
      ensureVisitor();
      const u = new URL("/api/product/stream", location.href);
      u.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const sock = new WebSocket(u);
      ws.current = sock;
      sock.onopen = () => {
        ended = null;
        useLive.getState().set({ product: "live", productEnded: null });
        window.clearTimeout(healthy);
        healthy = window.setTimeout(() => (tries = 0), HEALTHY_AFTER_MS);
        subscribe();
      };
      sock.onmessage = (ev) => {
        let m: Record<string, unknown>;
        try {
          m = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        switch (m.kind) {
          case "subscribed":
            own = m.private === true;
            // Asked for again on a connection already open: from this word on, not from the history after it.
            if (!room && !own) subscribed.current = false;
            setReaders(own ? "own" : "project");
            setRefusal("");
            setPresence((p) => (p.state === "connecting" ? { state: "idle", ahead: 0 } : p));
            break;
          case "history": {
            const history = (m.turns as Record<string, unknown>[]) ?? [];
            const stored = new Set(history.map((t) => String(t.id ?? "")));
            for (const u of unsentIn(key)) if (stored.has(u.turn.id)) settleUnsent(key, u.turn.id);
            const queued = unsentIn(key);
            // WHAT IS WRITTEN IN ONE'S OWN CONVERSATION GOES ONLY WHERE THE SERVER SAYS IT IS ONE'S OWN.
            // It opens the project's room to a browser it cannot tell from another, and there a message
            // stays here until the person says what becomes of it. It costs a private conversation
            // nothing: the server says which it opened before the history, and nothing went before that.
            const goes = room || own;
            // A LINE SENT AND NOT YET STORED stays drawn (the history cannot hold it), and is drawn once:
            // the history's own row replaces it by identity when the server does hold it.
            const waiting = new Set(queued.map((q) => q.turn.id));
            // WHAT THE STORE NOW HOLDS IS NOT KEPT TWICE, told by identity and never by the words
            // (the core's #402): a click's answer stays until the history holds the reply to that
            // click, and then the history's row is the one drawn. One nothing recorded stays, and so
            // does one that stands on the reply that asked: there the page leaves the row out instead.
            const answered = new Set(history.filter((t) => (t.role === "agent" || t.role === "assistant") && t.in_reply_to).map((t) => String(t.in_reply_to)));
            const read = history.map((t) => fromTurn(t, own));
            setTurns((prev) =>
              inTime(
                read,
                prev
                  .filter((t) => ((waiting.has(t.id) || (t.mine && t.sending)) && !stored.has(t.id)) || (t.local && (!(t.answers && answered.has(t.answers)) || standsOn(read, t))))
                  .map((t) => (waiting.has(t.id) ? { ...t, waits: !goes } : t)),
              ),
            );
            // The answer that was being written when the connection dropped, and has landed since.
            setWriting((w) => (w && answered.has(w.turn) ? null : w));
            setStaged((m.staged as Staged | null) ?? null);
            setEarlier(String(m.earlier ?? ""));
            setReady(true);
            setPresence((p) => (p.state === "connecting" ? { state: "idle", ahead: 0 } : p));
            subscribed.current = goes;
            lost.current = !goes;
            if (!goes) break;
            // WHAT THE SERVER DID NOT CONFIRM GOES NOW, in the order it was written: what was never
            // sent, and what went on a connection that dropped, where nobody can say whether it
            // arrived. One already on its way on this connection is left to it.
            for (const q of queued) {
              if (q.on === sock) continue;
              q.on = sock;
              sock.send(q.frame);
            }
            break;
          }
          case "earlier": {
            const before = ((m.turns as Record<string, unknown>[]) ?? []).map((t) => fromTurn(t, own));
            setTurns((t) => {
              // Pages can overlap: a message already drawn is never drawn again.
              // Nor twice inside one page.
              const have = new Set(t.map((x) => x.id));
              const page = before.filter((x) => !have.has(x.id) && have.add(x.id));
              return [...page, ...t];
            });
            setEarlier(String(m.earlier ?? ""));
            break;
          }
          case "said": {
            const id = String(m.id ?? "");
            // Said in another tab of the same browser, where this page did not draw it itself.
            const mine = own || Boolean(m.mine) || sentHere.has(id);
            settleUnsent(key, id);
            setTurns((t) =>
              t.some((x) => x.id === id)
                ? t.map((x) => (x.id === id ? { ...x, sending: false, waits: false } : x))
                : [...t, { id, who: "person", speaker: String(m.speaker ?? ""), text: String(m.text ?? ""), ts: new Date().toISOString(), mine, attachments: m.attachments as Turn["attachments"] }],
            );
            break;
          }
          case "reply_partial":
            setWriting({ turn: String(m.turn ?? ""), text: String(m.text ?? "") });
            break;
          case "status":
            // The server tells of ONE turn at a time. Told of another, or that this one's line is
            // cleared, what this one had written is gone: it ended with no answer, or gave its place
            // to the next, and with a message waiting no rest is told in between. An answer always
            // comes before this frame, so it never blinks out ahead of it.
            setWriting((w) => (w && (String(m.turn ?? "") !== w.turn || !m.text) ? null : w));
            break;
          case "reply": {
            const inReplyTo = String(m.in_reply_to ?? "");
            const watched = m.final !== false && Boolean(beingWritten.current?.text) && beingWritten.current?.turn === inReplyTo;
            // The answer takes the place of what was being written. A line that answers something
            // else, or nothing, can land in the middle of it and leaves it there, and so does the
            // hand-off of a long turn (`final: false`), which says that the answer is still to come.
            setWriting((w) => (w?.turn === inReplyTo && m.final !== false ? null : w));
            setTurns((t) => [...t, { id: String(m.id ?? mint()), who: "agent", speaker: "", text: String(m.text ?? ""), ts: new Date().toISOString(), mine: false, inReplyTo, ...askOf(m), proposes: titles(m), watched }]);
            break;
          }
          case "staged":
            setStaged((m.staged as Staged | null) ?? null);
            break;
          case "presence":
            setPresence({ state: (m.state as Presence["state"]) ?? "idle", ahead: Number(m.ahead ?? 0), stage: (m.stage as string) ?? null });
            // A turn can end with no reply, and the server sends no frame for a text that is gone: a
            // role that rests is writing nothing.
            if ((m.state ?? "idle") === "idle") setWriting(null);
            break;
          case "ack":
            // The core builds this frame flat, {kind, id, ok, text, state, ahead, product}
            // (beeverforge/api/product_chat.py at a855d23, L635-637) and sends it as it is
            // (ws.send_json(frame), L701); contract/events.schema.json nests these under `data`,
            // which the core does not do. A later ack with no text keeps the receipt already shown.
            settleUnsent(key, String(m.id ?? ""));
            if (m.ok === false) refusedOnSocket(project);
            setTurns((t) => t.map((x) => (x.id === m.id ? { ...x, sending: false, waits: false, refused: m.ok === false ? String(m.text ?? "refused") : undefined, receipt: m.ok === false ? undefined : m.text ? String(m.text) : x.receipt } : x)));
            break;
          case "refused":
            if (m.id) {
              settleUnsent(key, String(m.id));
              setTurns((t) => t.map((x) => (x.id === m.id ? { ...x, sending: false, waits: false, refused: String(m.why ?? "refused") } : x)));
            } else {
              allWait();
              // The conversation asked for was not opened, so nobody has said whose it is: neither what was said
              // of it before the connection dropped nor the word on one still open stands. A page of earlier
              // lines that broke is told the same way, and names the conversation, which is open still.
              if (!m.conversation) {
                own = false;
                subscribed.current = false;
                setReaders("");
              }
              setRefusal(String(m.why ?? "The conversation was refused."));
              setPresence((p) => (p.state === "connecting" ? { state: "idle", ahead: 0 } : p));
            }
            break;
          case "resync":
            subscribe();
            break;
          case "bye":
            ended = endedOf(m);
            sock.close();
            break;
        }
      };
      sock.onclose = () => {
        // One that was given up for a newer connection has nothing left to say.
        if (ws.current !== sock) return;
        window.clearTimeout(healthy);
        subscribed.current = false;
        if (stopped) return;
        allWait();
        // The page is reconnecting, not the role unreachable: "offline" is only what the server's
        // `presence` frame says of the role, and the next `subscribed` or `history` clears this.
        setPresence({ state: "connecting", ahead: 0 });
        if (tries >= MAX_ATTEMPTS) {
          // Out of attempts: an ending the server named stays what it was, never "offline".
          useLive.getState().set(ended ? { product: "ended", productEnded: ended } : { product: "offline" });
          return;
        }
        const wait = backoff(tries++);
        if (!ended) {
          useLive.getState().set({ product: "reconnecting" });
          timer = window.setTimeout(open, wait);
          return;
        }
        // The gate ended it: say so, and come back only once the gate answers. A product-only
        // credential is checked with a read it may make: the product room's.
        useLive.getState().set({ product: "ended", productEnded: ended });
        timer = window.setTimeout(async () => {
          if (stopped) return;
          const answer = await askGate(PRODUCT_READ);
          if (stopped || ws.current !== sock) return;
          if (answer === "open") open();
          else if (answer === "not_allowed") useLive.getState().set({ product: "ended", productEnded: { why: "not_allowed", detail: ended?.detail ?? "" } });
          else sock.onclose?.(new CloseEvent("close"));
        }, wait);
      };
    };
    // ASKED FOR, OR THE NETWORK IS BACK: open now, with the attempts counted from the start. The tries
    // end after a few minutes, and a message that waits would otherwise wait for a reload that loses it.
    // `anew`: the one that is open is given up for another, because who this browser is may have changed,
    // and the server asks that of a connection once. What it said of the last one is said no more.
    reopen.current = (anew = false) => {
      const last = ws.current;
      if (stopped || (!anew && last && last.readyState <= WebSocket.OPEN)) return;
      window.clearTimeout(timer);
      tries = 0;
      if (anew) {
        subscribed.current = false;
        setReaders("");
        setRefusal("");
        setPresence({ state: "connecting", ahead: 0 });
      } else useLive.getState().set({ product: "reconnecting" });
      open();
      last?.close();
    };
    const online = () => reopen.current();
    window.addEventListener("online", online);
    open();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", online);
      ws.current?.close();
    };
  }, [project, room, session, key]);

  // THE SENDER'S OWN MESSAGE CARRIES ITS FILES AT ONCE: the server's `said` for it only confirms
  // it, so a message drawn without them stayed blank (a message of files alone) until the
  // conversation was read again. The frame names them by id, as the server keeps them.
  const say = useCallback((text: string, attachments: NonNullable<Turn["attachments"]> = [], context?: Record<string, unknown>) => {
    const id = mint();
    const ids = attachments.map((a) => a.id).filter(Boolean);
    const frame = JSON.stringify({ kind: "say", id, text, ...(ids.length ? { attachments: ids } : {}), ...(context ? { context } : {}) });
    const sock = ws.current;
    const live = sock && sock.readyState === WebSocket.OPEN && subscribed.current ? sock : null;
    const turn: Turn = { id, who: "person", speaker: "you", text, ts: new Date().toISOString(), mine: true, sending: true, waits: !live && lost.current, ...(attachments.length ? { attachments } : {}) };
    setTurns((t) => [...t, turn]);
    sentHere.add(id);
    // NEVER REFUSED FOR THE CONNECTION: held until the server answers for it, and sent now if it can be.
    holdUnsent(key, { turn, frame, on: live });
    live?.send(frame);
  }, [key]);

  /** Takes a message that has not gone out of the conversation. */
  const withdraw = useCallback((id: string) => {
    settleUnsent(key, id);
    setTurns((t) => t.filter((x) => x.id !== id));
  }, [key]);

  const loadEarlier = useCallback(() => {
    if (earlier) ws.current?.send(JSON.stringify({ kind: "earlier", before: earlier }));
  }, [earlier]);

  /** What a click on a proposal came to, drawn at once: the server records it in the
   *  conversation and sends no frame for it, so without this it appeared only after a reconnect. */
  const note = useCallback((text: string, how: Partial<Pick<Turn, "answers" | "label" | "outcome" | "pressed" | "token" | "on" | "ts">> = {}) => {
    const drawn: Turn = { id: mint(), who: "agent", speaker: "", text, ts: new Date().toISOString(), mine: false, local: true, ...how };
    setTurns((t) =>
      // A history read while the click was on its way may already hold the recorded reply to it.
      how.answers && t.some((x) => x.inReplyTo === how.answers) && !standsOn(t, drawn) ? t : [...t, drawn],
    );
  }, []);

  const reconnect = useCallback((anew = false) => reopen.current(anew), []);

  return { turns, writing, staged, setStaged, presence, earlier, loadEarlier, say, note, withdraw, ready, refusal, readers, reconnect };
}

export const newSession = mint;
