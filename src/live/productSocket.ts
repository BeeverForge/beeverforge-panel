// The conversation with the product role (`/api/product/stream`): one socket, re-subscribed as the
// person moves between the project's room and their own conversations. Sent messages show at once
// and are confirmed by the server's `ack`; what waits for a yes arrives as `staged`.
import { useCallback, useEffect, useRef, useState } from "react";
import { askGate, backoff, type Ended, endedOf, HEALTHY_AFTER_MS, MAX_ATTEMPTS, PRODUCT_READ } from "./gate";
import { useLive } from "./status";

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
}

export interface Staged {
  token: string;
  approve: string;
  reject: string;
}

export interface Presence {
  state: "idle" | "thinking" | "answering" | "offline" | "connecting";
  ahead: number;
  stage?: string | null;
}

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

function fromTurn(t: Record<string, unknown>): Turn {
  return {
    // A turn with no id is told by its time, author and words, so the same one read twice is one.
    id: String(t.id || `${String(t.ts ?? "")}|${String(t.actor ?? "")}|${String(t.text ?? "")}`),
    who: t.role === "agent" || t.role === "assistant" ? "agent" : "person",
    speaker: String(t.actor ?? ""),
    text: String(t.text ?? ""),
    ts: String(t.ts ?? ""),
    mine: Boolean(t.mine),
    attachments: (t.attachments as Turn["attachments"]) ?? undefined,
    inReplyTo: String(t.in_reply_to ?? ""),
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
  const [turns, setTurns] = useState<Turn[]>([]);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [presence, setPresence] = useState<Presence>({ state: "connecting", ahead: 0 });
  // KEPT APART FROM THE LINES: it is no line of the conversation until its `reply` lands, and that
  // frame, never this text, is the answer. A connection that drops leaves what was read on screen.
  const [writing, setWriting] = useState<Writing | null>(null);
  const [earlier, setEarlier] = useState("");
  const [ready, setReady] = useState(false);
  const [refusal, setRefusal] = useState("");
  const ws = useRef<WebSocket | null>(null);
  // What was said before this conversation was subscribed: shown at once, sent once it is.
  const outbox = useRef<{ id: string; frame: string }[]>([]);
  const subscribed = useRef(false);

  useEffect(() => {
    let tries = 0;
    let timer: number | undefined;
    let stopped = false;
    let ended: Ended | null = null;
    // The attempts start over only once a connection has stayed up for HEALTHY_AFTER_MS, never on a
    // frame: every reopen is answered with `history`, so a server that ends the socket right after
    // it would otherwise never run out of attempts.
    let healthy: number | undefined;
    subscribed.current = false;
    const subscribe = () => {
      const sock = ws.current;
      if (!sock || sock.readyState !== WebSocket.OPEN || !project) return;
      sock.send(JSON.stringify({ kind: "subscribe", project, room, ...(room ? {} : { session }) }));
    };
    const open = () => {
      if (stopped) return;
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
            setPresence((p) => (p.state === "connecting" ? { state: "idle", ahead: 0 } : p));
            break;
          case "history": {
            const queued = outbox.current;
            outbox.current = [];
            const history = (m.turns as Record<string, unknown>[]) ?? [];
            const stored = new Set(history.map((t) => String(t.id ?? "")));
            // A LINE SENT AND NOT YET STORED stays drawn (the history cannot hold it), and is drawn once:
            // the history's own row replaces it by identity when the server does hold it.
            const waiting = new Set(queued.map((q) => q.id));
            // WHAT THE STORE NOW HOLDS IS NOT KEPT TWICE, told by identity and never by the words
            // (the core's #402): a click's answer stays until the history holds the reply to that
            // click, and then the history's row is the one drawn. One nothing recorded stays.
            const answered = new Set(history.filter((t) => (t.role === "agent" || t.role === "assistant") && t.in_reply_to).map((t) => String(t.in_reply_to)));
            setTurns((prev) => inTime(history.map(fromTurn), prev.filter((t) => (waiting.has(t.id) || (t.mine && t.sending)) && !stored.has(t.id) || (t.local && !(t.answers && answered.has(t.answers))))));
            // The answer that was being written when the connection dropped, and has landed since.
            setWriting((w) => (w && answered.has(w.turn) ? null : w));
            setStaged((m.staged as Staged | null) ?? null);
            setEarlier(String(m.earlier ?? ""));
            setReady(true);
            setPresence((p) => (p.state === "connecting" ? { state: "idle", ahead: 0 } : p));
            subscribed.current = true;
            for (const q of queued) sock.send(q.frame);
            break;
          }
          case "earlier":
            setTurns((t) => {
              // Pages can overlap: a message already drawn is never drawn again.
              // Nor twice inside one page.
              const have = new Set(t.map((x) => x.id));
              const page = ((m.turns as Record<string, unknown>[]) ?? []).map(fromTurn).filter((x) => !have.has(x.id) && have.add(x.id));
              return [...page, ...t];
            });
            setEarlier(String(m.earlier ?? ""));
            break;
          case "said": {
            const id = String(m.id ?? "");
            setTurns((t) =>
              t.some((x) => x.id === id)
                ? t.map((x) => (x.id === id ? { ...x, sending: false } : x))
                : [...t, { id, who: "person", speaker: String(m.speaker ?? ""), text: String(m.text ?? ""), ts: new Date().toISOString(), mine: Boolean(m.mine), attachments: m.attachments as Turn["attachments"] }],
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
          case "reply":
            // The answer takes the place of what was being written. A line that answers something
            // else, or nothing, can land in the middle of it and leaves it there, and so does the
            // hand-off of a long turn (`final: false`), which says that the answer is still to come.
            setWriting((w) => (w?.turn === String(m.in_reply_to ?? "") && m.final !== false ? null : w));
            setTurns((t) => [...t, { id: String(m.id ?? mint()), who: "agent", speaker: "", text: String(m.text ?? ""), ts: new Date().toISOString(), mine: false }]);
            break;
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
            setTurns((t) => t.map((x) => (x.id === m.id ? { ...x, sending: false, refused: m.ok === false ? String(m.text ?? "refused") : undefined, receipt: m.ok === false ? undefined : m.text ? String(m.text) : x.receipt } : x)));
            break;
          case "refused":
            if (m.id) setTurns((t) => t.map((x) => (x.id === m.id ? { ...x, sending: false, refused: String(m.why ?? "refused") } : x)));
            else {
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
        window.clearTimeout(healthy);
        subscribed.current = false;
        if (stopped) return;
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
          if (stopped) return;
          if (answer === "open") open();
          else if (answer === "not_allowed") useLive.getState().set({ product: "ended", productEnded: { why: "not_allowed", detail: ended?.detail ?? "" } });
          else sock.onclose?.(new CloseEvent("close"));
        }, wait);
      };
    };
    open();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      ws.current?.close();
    };
  }, [project, room, session]);

  // THE SENDER'S OWN MESSAGE CARRIES ITS FILES AT ONCE: the server's `said` for it only confirms
  // it, so a message drawn without them stayed blank (a message of files alone) until the
  // conversation was read again. The frame names them by id, as the server keeps them.
  const say = useCallback((text: string, attachments: NonNullable<Turn["attachments"]> = [], context?: Record<string, unknown>) => {
    const id = mint();
    const ids = attachments.map((a) => a.id).filter(Boolean);
    const frame = JSON.stringify({ kind: "say", id, text, ...(ids.length ? { attachments: ids } : {}), ...(context ? { context } : {}) });
    setTurns((t) => [...t, { id, who: "person", speaker: "you", text, ts: new Date().toISOString(), mine: true, sending: true, ...(attachments.length ? { attachments } : {}) }]);
    const sock = ws.current;
    if (sock && sock.readyState === WebSocket.OPEN && subscribed.current) sock.send(frame);
    else outbox.current.push({ id, frame });
    return true;
  }, []);

  const loadEarlier = useCallback(() => {
    if (earlier) ws.current?.send(JSON.stringify({ kind: "earlier", before: earlier }));
  }, [earlier]);

  /** What a click on a proposal came to, drawn at once: the server records it in the
   *  conversation and sends no frame for it, so without this it appeared only after a reconnect. */
  const note = useCallback((text: string, how: { answers?: string; label?: string } = {}) => {
    setTurns((t) =>
      // A history read while the click was on its way may already hold the recorded reply to it.
      how.answers && t.some((x) => x.inReplyTo === how.answers) ? t : [...t, { id: mint(), who: "agent", speaker: "", text, ts: new Date().toISOString(), mine: false, local: true, ...how }],
    );
  }, []);

  return { turns, writing, staged, setStaged, presence, earlier, loadEarlier, say, note, ready, refusal };
}

export const newSession = mint;
