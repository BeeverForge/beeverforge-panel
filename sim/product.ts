// The product role's conversation (`/api/product/stream`) and the rows that belong to it. The
// role's reads — requirements, documents, the agenda, its board — are the rig's own, from the
// context repositories the seed wrote; only what needs a model to answer is simulated here: the
// replies, the conversations they live in, and the proposals they stage for a person's yes.
import type http from "node:http";
import type { Duplex } from "node:stream";
import { randomUUID } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { Refused, type Factory } from "./factory.ts";
import { Parks } from "./parks.ts";

type Handler = (req: http.IncomingMessage, res: http.ServerResponse, m: RegExpMatchArray, url: URL) => unknown;

interface Turn {
  role: "person" | "agent";
  actor: string;
  text: string;
  ts: string;
  id: string;
  in_reply_to: string;
  mine: boolean;
  overheard: boolean;
  /** Required since core 9d040c7d: how long the turn took, `null` when nothing timed it. */
  took_s: number | null;
}

interface Staged {
  token: string;
  approve: string;
  reject: string;
  typed: string;
  /** What a yes records. */
  records: string;
  /** The requirement a draft stages, whole, as the core's `engine.proposal_frame` frames it. */
  proposal: Record<string, unknown> | null;
}

/**
 * THE REQUIREMENT A DRAFT STAGES, as the core frames it at 9d040c7d (`engine.proposal_of`, then
 * `proposal_frame`): title, every criterion, the open questions, the summary as a list of lines, the
 * record's language, `relations` (what it supersedes and affects) and `related` (the requirements it
 * relies on, narrows, repeats or reverses, each `{number, kind, text}`). It is the same object in the
 * reply's `proposal` and in `staged.proposal`, and in the history's `staged`.
 */
function requirementOf(what: string): Record<string, unknown> {
  const title = `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
  return {
    title,
    criteria: ["I will draft the criteria with you before anything is built."],
    questions: [],
    summary: [title],
    record_language: "en",
    relations: { supersedes: [], affects: [] },
    related: [],
  };
}

interface Conversation {
  /** Its name on the wire: every frame of a conversation says which it is of. */
  key: string;
  turns: Turn[];
  staged: Staged | null;
  /** What the turn under way has told so far: a page that joins in the middle of it is handed it. */
  under: { status: Record<string, unknown>; partial: Record<string, unknown> | null } | null;
  title: string;
  sockets: Set<WebSocket>;
}

const AGENT = "Nina";
/** How many times an answer is told while it is written, before it lands whole. */
const PARTIALS = 6;
/** The catalogue rows the product area answers itself; every other `product_*` row is the rig's. */
export const PRODUCT_ACTIONS = ["product_answer", "product_sessions", "product_session_rename", "product_session_delete", "product_resume_parked"] as const;

export class ProductRoom {
  private sockets = new WebSocketServer({ noServer: true });
  private conversations = new Map<string, Conversation>();
  private seq = 1;

  constructor(private factory: Factory, private parks: Parks = new Parks()) {
    this.sockets.on("connection", (ws: WebSocket) => this.serve(ws));
  }

  private key(project: string, room: boolean, session: string) {
    return `${project}:${room ? "#room" : session}`;
  }

  private conversation(key: string): Conversation {
    let c = this.conversations.get(key);
    if (!c) {
      c = { key, turns: [], staged: null, under: null, title: "", sockets: new Set() };
      this.conversations.set(key, c);
    }
    return c;
  }

  handles(name: string): boolean {
    return (PRODUCT_ACTIONS as readonly string[]).includes(name);
  }

  async act(name: string, params: Record<string, unknown>): Promise<[string, Record<string, unknown>]> {
    const project = String(params.project ?? "");
    switch (name) {
      case "product_sessions": {
        const sessions = [...this.conversations.entries()]
          .filter(([k, c]) => k.startsWith(`${project}:`) && !k.endsWith(":#room") && c.turns.length)
          .map(([k, c]) => {
            const last = c.turns.at(-1)!;
            return { session: k.slice(project.length + 1), title: c.title || c.turns[0]!.text.slice(0, 60), last: last.text.slice(0, 90), last_ts: last.ts };
          })
          .sort((a, b) => b.last_ts.localeCompare(a.last_ts));
        return [`${sessions.length} conversation(s) of yours with the product role`, { room: { key: project }, sessions, keyed: false, agent: AGENT }];
      }
      case "product_session_rename": {
        const c = this.conversations.get(`${project}:${String(params.session ?? "")}`);
        if (!c) throw new Refused(404, "that conversation is not one of yours");
        c.title = String(params.title ?? "").trim();
        return ["renamed", { session: params.session, title: c.title }];
      }
      case "product_session_delete": {
        const k = `${project}:${String(params.session ?? "")}`;
        if (!this.conversations.delete(k)) throw new Refused(404, "that conversation is not one of yours");
        return [`erased — ${AGENT} will not remember what you said in it`, {}];
      }
      case "product_resume_parked":
        return this.parks.resume(project, params);
      case "product_answer": {
        const consent = params.yes === true || (typeof params.yes === "string" && ["true", "yes", "y", "1"].includes(params.yes.trim().toLowerCase()));
        if (!consent) throw new Refused(400, "nothing was answered — send yes to confirm what was staged");
        const token = String(params.token ?? "").trim();
        if (!token) throw new Refused(400, "which proposal — the token is missing");
        const answer = String(params.answer ?? "").trim().toLowerCase();
        if (answer !== "approve" && answer !== "reject") throw new Refused(400, "a staged proposal is answered with approve or reject");
        const found = [...this.conversations.values()].find((c) => c.staged?.token === token);
        if (!found?.staged) throw new Refused(409, "that proposal changed or was already answered — nothing was recorded");
        const yes = answer === "approve";
        const staged = found.staged;
        found.staged = null;
        const said = yes ? `Recorded: ${staged.records}` : "Not recorded. Nothing was written.";
        // AS THE CORE ANSWERS A CLICK (`confirm.answer_staged`, the core's #402): an approval is
        // recorded in the conversation, the person's "sim" under the click's own id and the answer as
        // the reply to it; a rejection records nothing. NO FRAME GOES OUT for either — the answer
        // is not the conversation's workflow speaking — so a page sees it only in what this row
        // returns, or in the history it is handed when it subscribes again. Sending a reply here
        // made the page look as if it drew the answer when it dropped it (#76).
        if (yes) {
          const id = String(params.message_id ?? "").trim() || randomUUID();
          const ts = new Date().toISOString();
          found.turns.push({ role: "person", actor: "you", text: "sim", ts, id, in_reply_to: "", mine: true, overheard: false, took_s: null });
          found.turns.push({ role: "agent", actor: AGENT, text: said, ts, id: `r${this.seq++}`, in_reply_to: id, mine: false, overheard: false, took_s: null });
        }
        return [said, { outcome: yes ? "done" : "rejected" }];
      }
      default:
        return [`${name} ran`, {}];
    }
  }

  routes(): [string, string, Handler][] {
    return [];
  }

  upgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
    this.sockets.handleUpgrade(req, socket, head, (ws) => this.sockets.emit("connection", ws, req));
  }

  private broadcast(c: Conversation, frame: Record<string, unknown>) {
    const text = JSON.stringify({ conversation: c.key, ...frame });
    for (const ws of c.sockets) if (ws.readyState === ws.OPEN) ws.send(text);
  }

  /** THE TURN'S STAGE, as the core tells it: in the presence, and in a `status` frame of its own for
   *  the message being answered (`_Watch._stream`, core 391c05e8). */
  private doing(c: Conversation, project: string, conversation: string, turn: string, stage: string) {
    this.broadcast(c, { kind: "presence", product: project, state: "thinking", ahead: 0, stage });
    const status = { kind: "status", product: project, conversation, turn, text: stage };
    c.under = { status, partial: c.under?.partial ?? null };
    this.broadcast(c, status);
  }

  /** THE ANSWER AS IT IS WRITTEN: the text so far, whole each time, about every 150 ms, and then the
   *  `reply`, which is the answer. Nothing says that the last partial is gone, as in the core. */
  private write(c: Conversation, project: string, conversation: string, text: string, inReplyTo: string, staged?: Staged) {
    this.doing(c, project, conversation, inReplyTo, "writing the answer");
    const words = text.split(/(?<=\s)/);
    let n = 0;
    const tell = () => {
      n += 1;
      if (n > PARTIALS) return this.reply(c, project, text, inReplyTo, staged);
      const partial = { kind: "reply_partial", product: project, conversation, turn: inReplyTo, text: words.slice(0, Math.ceil((words.length * n) / (PARTIALS + 1))).join("").trimEnd(), n };
      if (c.under) c.under.partial = partial;
      this.broadcast(c, partial);
      setTimeout(tell, 150);
    };
    tell();
  }

  private reply(c: Conversation, project: string, text: string, inReplyTo: string, staged?: Staged) {
    const status = c.under?.status;
    c.under = null;
    const id = `r${this.seq}`;
    c.turns.push({ role: "agent", actor: AGENT, text, ts: new Date().toISOString(), id, in_reply_to: inReplyTo, mine: false, overheard: false, took_s: null });
    this.broadcast(c, { kind: "presence", product: project, state: "answering", ahead: 0 });
    // `proposal`, `batch`, `took_s`, `filed` and `performed` are required on a reply since core 9d040c7d
    // (a conversation that stages none of them says so: null, null, null, [], []).
    this.broadcast(c, { kind: "reply", product: project, seq: this.seq++, id, text, type: "answer", in_reply_to: inReplyTo, options: staged ? { token: staged.token, approve: staged.approve, reject: staged.reject, typed: staged.typed } : null, proposal: staged?.proposal ?? null, batch: null, final: true, took_s: null, filed: [], performed: [] });
    if (staged) {
      c.staged = staged;
      this.broadcast(c, { kind: "staged", product: project, staged: { token: staged.token, approve: staged.approve, reject: staged.reject, proposal: staged.proposal } });
    }
    this.broadcast(c, { kind: "presence", product: project, state: "idle", ahead: 0 });
    // The line that goes is said as cleared, for the message it was about.
    if (status) this.broadcast(c, { ...status, text: "" });
  }

  private serve(ws: WebSocket) {
    let current: Conversation | null = null;
    let project = "";
    let conversation = "";
    const send = (frame: Record<string, unknown>) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(current ? { conversation: current.key, ...frame } : frame));
    send({ kind: "hello" });
    ws.on("close", () => current?.sockets.delete(ws));
    ws.on("message", (raw) => {
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      if (m.kind === "subscribe") {
        current?.sockets.delete(ws);
        project = String(m.project ?? "");
        const room = Boolean(m.room);
        const session = String(m.session ?? "");
        conversation = this.key(project, room, session);
        current = this.conversation(conversation);
        current.sockets.add(ws);
        const s = current.staged;
        // WHO READS IT, as the core's `product.shared.audience` says it for the room and for a
        // person's own conversation: the frame carries it since the core's 0.3.9 (#1044).
        const audience = room
          ? { audience: "project", kind: "room", readers: "Everybody in the project can read this conversation and write in it." }
          : { audience: "owner", kind: "private", readers: "Only you can read this conversation. Nobody else in the project sees it unless you share it." };
        send({ kind: "subscribed", project, product: project, private: !room, room, session, audience });
        send({ kind: "history", product: project, turns: current.turns.slice(-40), staged: s ? { token: s.token, approve: s.approve, reject: s.reject, proposal: s.proposal } : null, earlier: current.turns.length > 40 ? "40" : "" });
        // THE PRESENCE IS TOLD TO WHOEVER SUBSCRIBES, after the history, a rest too
        // (`ProductChat.subscribe`): it is how a page that comes back hears that the turn it was
        // reading has ended. Then a turn already under way, as the others were told of it.
        const { status, partial } = current.under ?? { status: null, partial: null };
        send({ kind: "presence", product: project, state: status ? "thinking" : "idle", ahead: 0, ...(status ? { stage: status.text } : {}) });
        if (status) send(status);
        if (partial) send(partial);
        return;
      }
      if (m.kind === "earlier" && current) {
        const before = Number(m.before ?? 0);
        const from = Math.max(0, current.turns.length - before - 40);
        send({ kind: "earlier", product: project, turns: current.turns.slice(from, current.turns.length - before), earlier: from > 0 ? String(before + 40) : "" });
        return;
      }
      if (m.kind === "say" && current) {
        const c = current;
        const id = String(m.id ?? randomUUID());
        const text = String(m.text ?? "").trim();
        if (!text) return;
        c.turns.push({ role: "person", actor: "you", text, ts: new Date().toISOString(), id, in_reply_to: "", mine: true, overheard: false, took_s: null });
        send({ kind: "ack", id, ok: true, text: "received", product: project });
        this.broadcast(c, { kind: "said", product: project, seq: this.seq++, id, text, speaker: "you", mine: true, overheard: false });
        const [asked, about] = [project, conversation];
        this.doing(c, asked, about, id, "reading the requirements and the board");
        setTimeout(() => {
          const [said, staged] = this.answer(asked, text);
          this.write(c, asked, about, said, id, staged);
        }, 2600);
      }
    });
  }

  private answer(project: string, text: string): [string, Staged | undefined] {
    const live = this.factory.live(project);
    if (/\b(need|want|add|should|could we|please)\b/i.test(text)) {
      const what = text.replace(/^@?\w+[,:]?\s*/i, "").replace(/[.?!]+$/, "");
      return [
        `I can write that down as a requirement:\n\n**${what.charAt(0).toUpperCase()}${what.slice(1)}**\n\n- Asked by: you\n- What must be true: I will draft the criteria with you before anything is built.\n\nIt lands as *proposed*; nothing is built until somebody accepts it.`,
        { token: randomUUID(), approve: "Confirm and record", reject: "Do not record", typed: "Or just reply yes or no.", records: `a proposed requirement — "${what}"`, proposal: requirementOf(what) },
      ];
    }
    if (/status|where|progress|doing|shipped|done/i.test(text)) {
      if (live) return [`#${live.issue} — **${live.title}** — is being built right now: ${live.state.replaceAll("_", " ")}. I will tell you here when it ships.`, undefined];
      return ["Nothing is being built on this product at this moment. The next card in TO-DO starts at the next pickup.", undefined];
    }
    return ["I have noted that. I will check it against the written requirements and come back to you here with what I find.", undefined];
  }
}
