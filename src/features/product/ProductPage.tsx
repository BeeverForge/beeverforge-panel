// The product owner's room: talk to the product role in plain words, see what was written down,
// what waits on you, the documents it reads, the cards being built, and the system it knows.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Tabs from "@radix-ui/react-tabs";
import { act } from "../../api/actions";
import { isGatewayFailure, Refusal } from "../../api/http";
import { q } from "../../api/queries";
import { useScope } from "../../api/scope";
import { landingLine } from "../../app/lines";
import type { ActResult } from "../../api/types";
import { newSession, useProductConversation, type Turn } from "../../live/productSocket";
import { endedWord } from "../../live/gate";
import { useLive } from "../../live/status";
import { ago, useNow } from "../../live/clock";
import { JobsStale } from "../../live/JobsStale";
import { holdsLine, useJobsRead } from "../../live/jobsRead";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { Markdown } from "../../ui/Markdown";
import { toast } from "../../ui/toast";
import { bytes, named, useAttachments } from "./attachments";
import { ProductCard } from "./ProductCard";
import { PreviewWalk } from "./PreviewWalk";
import { SystemMap } from "./SystemMap";
import { ProductDocuments } from "./ProductDocuments";
import { PresenceLine } from "./PresenceLine";
import s from "./product.module.css";

interface Requirement {
  number: number;
  title: string;
  status: string;
  asked_by?: string;
  date?: string;
  came_from_the_code?: boolean;
  evidence?: string;
  unfiled?: string[];
}

const useAct = <T,>(name: string, project: string, extra: Record<string, unknown> = {}) =>
  useQuery({
    queryKey: ["product-act", name, project, extra],
    queryFn: () => act(name, { project, ...extra }) as Promise<ActResult & { data?: T }>,
    enabled: Boolean(project),
    staleTime: 10_000,
  });

export function ProductIndex() {
  const list = useQuery(q.productProjects());
  if (list.isPending) return <Skeleton w="100%" h={300} />;
  const line = landingLine((list.data ?? []).map((p) => p.name ?? "").filter(Boolean));
  if (line) return <Navigate to="/p/$project/product" params={{ project: line }} replace />;
  if (list.isError) return <Note tone="alarm">The projects with a product role could not be read — {list.error.message}</Note>;
  return <Note>No project here has a product role yet — the product room opens once one does.</Note>;
}

/** What was typed in each conversation and not sent, kept while the person is in another one. */
const drafts = new Map<string, string>();

/** The room as its address opens it: a card or preview link names a card, and a preview link asks
 *  to walk into its preview (`/p/<p>/product?card=<ref>&preview=true`, from `LinkLanding`, #248). */
export function ProductRoute() {
  const search = useSearch({ from: "/p/$project/product" });
  const navigate = useNavigate({ from: "/p/$project/product" });
  const address = useCallback((card?: string) => void navigate({ search: card ? { card } : {}, replace: true }), [navigate]);
  return <ProductPage card={search.card} preview={Boolean(search.preview)} onCardAddress={address} />;
}

interface Linked {
  /** The card a link opened the room on. */
  card?: string;
  /** Walk into that card's preview, once. */
  preview?: boolean;
  /** Writes the card on screen into the address, or none. */
  onCardAddress?: (card?: string) => void;
}

export function ProductPage({ card, preview = false, onCardAddress }: Linked = {}) {
  const { project } = useParams({ from: "/p/$project/product" });
  const [room, setRoom] = useState(() => localStorage.getItem("bf.prod.room") !== "0");
  // A conversation belongs to one product, so the one left open is remembered per product.
  const kept = `bf.prod.session.${project}`;
  const [session, setSession] = useState(() => localStorage.getItem(kept) ?? "");
  // A card a link named is open on the Cards tab, and on a narrow screen the product side shows.
  const [tab, setTab] = useState(() => (card ? "board" : (localStorage.getItem("bf.prod.tab") ?? "reqs")));
  // Below the width where the product sits beside the conversation, one of the two shows at a time.
  // Both stay mounted, so a half-written message is still there when the person comes back.
  const [view, setView] = useState<"chat" | "product">(card ? "product" : "chat");
  // A link followed while the room is already open names another card.
  const [linked, setLinked] = useState(card);
  if (card !== linked) {
    setLinked(card);
    if (card) {
      setTab("board");
      setView("product");
    }
  }
  // THE WALK INTO THE PREVIEW IS TAKEN ONCE: the address forgets it at once and keeps the card, so
  // Back from the preview lands on the card and does not walk in again.
  const [walk, setWalk] = useState(() => (preview && card ? card : ""));
  useEffect(() => {
    if (preview) onCardAddress?.(card);
  }, [preview, card, onCardAddress]);
  const [seed, setSeed] = useState<{ text: string; n: number }>({ text: "", n: 0 });
  // The newest "Ask" start already put in a box, per page: a conversation opened again does not take it twice.
  const seeded = useRef(0);
  const status = useAct<{ requirements?: number }>("product_status", project);
  const sessions = useAct<{ sessions?: { session: string; title: string; last: string; last_ts: string }[]; agent?: string }>("product_sessions", project);
  const agent = sessions.data?.data?.agent || "the product role";

  useEffect(() => localStorage.setItem("bf.prod.room", room ? "1" : "0"), [room]);
  useEffect(() => localStorage.setItem(kept, session), [kept, session]);
  useEffect(() => localStorage.setItem("bf.prod.tab", tab), [tab]);

  // "Ask" lands on the conversation, so the filled message box is the one the person sees.
  const prefill = (text: string) => {
    setView("chat");
    setSeed((st) => ({ text, n: st.n + 1 }));
  };

  return (
    <div className={s.room} data-view={view}>
      <div className={s.views} role="group" aria-label="Show">
        <button type="button" className={s.view} aria-label="Conversation" aria-pressed={view === "chat"} onClick={() => setView("chat")}>
          Conversation
        </button>
        <button
          type="button"
          className={s.view}
          aria-label="Product: requirements, pending, documents, cards, system"
          aria-pressed={view === "product"}
          onClick={() => setView("product")}
        >
          Product
        </button>
      </div>
      <aside className={s.rail} aria-label="Conversations">
        <div className={s.railHead}>
          <span className={s.avatar} aria-hidden="true">
            {agent.charAt(0).toUpperCase()}
          </span>
          <div>
            <b>{project}</b>
            <span className={s.sub}>with {agent}</span>
          </div>
        </div>
        <Button
          icon="plus"
          size="sm"
          onClick={() => {
            setRoom(false);
            setSession(newSession());
          }}
        >
          New conversation
        </Button>
        <h2 className={s.railSec}>Shared with the project</h2>
        <button type="button" className={s.conv} aria-current={room || undefined} onClick={() => setRoom(true)}>
          <b># Project room</b>
          <span>everybody on the project</span>
        </button>
        <h2 className={s.railSec}>Only you</h2>
        <button type="button" className={s.conv} aria-current={(!room && !session) || undefined} onClick={() => (setRoom(false), setSession(""))}>
          <b>Your first conversation</b>
          <span>private — only you</span>
        </button>
        {(sessions.data?.data?.sessions ?? [])
          .filter((x) => x.session)
          .map((x) => (
            <Session key={x.session} project={project} x={x} on={!room && session === x.session} onOpen={() => (setRoom(false), setSession(x.session))} onGone={() => session === x.session && setSession("")} />
          ))}
        <p className={s.railNote}>{room ? "The project room: everybody on the project reads and writes here, and the role answers what names it." : "Only you can read this conversation."}</p>
      </aside>

      <Conversation key={`${project}:${room ? "#room" : session}`} draftKey={`${project}:${room ? "#room" : session}`} project={project} agent={agent} room={room} session={session} seed={seed} seededRef={seeded} />

      <aside className={s.side} aria-label="The product">
        {status.data?.message && (
          <div className={s.status}>
            <Markdown>{status.data.message}</Markdown>
          </div>
        )}
        <Tabs.Root value={tab} onValueChange={setTab}>
          <Tabs.List className={s.tabs} aria-label="The product">
            <Tabs.Trigger value="reqs" className={s.tab}>
              Requirements
            </Tabs.Trigger>
            <Tabs.Trigger value="agenda" className={s.tab}>
              Pending
            </Tabs.Trigger>
            <Tabs.Trigger value="docs" className={s.tab}>
              Documents
            </Tabs.Trigger>
            <Tabs.Trigger value="board" className={s.tab}>
              Cards
            </Tabs.Trigger>
            <Tabs.Trigger value="system" className={s.tab}>
              System
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="reqs" className={s.pane}>
            {/* Offered whatever the read below came to: the page says why it cannot list them. */}
            <Link to="/p/$project/product/requirements" params={{ project }} className={s.allReqs}>
              All requirements, with filters
            </Link>
            <Requirements project={project} onAsk={(n, t) => prefill(`About requirement ${n} (${t}): `)} />
          </Tabs.Content>
          <Tabs.Content value="agenda" className={s.pane}>
            <Agenda project={project} />
          </Tabs.Content>
          <Tabs.Content value="docs" className={s.pane}>
            <ProductDocuments project={project} onAsk={(p) => prefill(`About ${p}: `)} />
          </Tabs.Content>
          <Tabs.Content value="board" className={s.pane}>
            <Cards
              project={project}
              card={card}
              walk={walk}
              onLeave={() => {
                setWalk("");
                onCardAddress?.(undefined);
              }}
            />
          </Tabs.Content>
          <Tabs.Content value="system" className={s.pane}>
            <SystemMap project={project} />
          </Tabs.Content>
        </Tabs.Root>
      </aside>
    </div>
  );
}

function Session({ project, x, on, onOpen, onGone }: { project: string; x: { session: string; title: string; last: string; last_ts: string }; on: boolean; onOpen: () => void; onGone: () => void }) {
  const client = useQueryClient();
  const now = useNow();
  const [renaming, setRenaming] = useState(false);
  const del = useMutation({
    mutationFn: () => act("product_session_delete", { project, session: x.session }),
    onSuccess: (out) => {
      toast.ok("Conversation deleted", out.message);
      onGone();
      void client.invalidateQueries({ queryKey: ["product-act", "product_sessions", project] });
    },
    onError: (e) => toast.alarm("Not deleted", (e as Error).message),
  });
  const rename = useMutation({
    mutationFn: (title: string) => act("product_session_rename", { project, session: x.session, title }),
    onSettled: () => void client.invalidateQueries({ queryKey: ["product-act", "product_sessions", project] }),
  });
  return (
    <div className={s.convRow}>
      {renaming ? (
        <input
          className={s.rename}
          defaultValue={x.title}
          ref={(el) => el?.focus()}
          aria-label="Conversation name"
          onBlur={(e) => (setRenaming(false), rename.mutate(e.target.value.trim()))}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setRenaming(false);
          }}
        />
      ) : (
        <button type="button" className={s.conv} aria-current={on || undefined} onClick={onOpen}>
          <b>{x.title || "Untitled conversation"}</b>
          <span>
            {x.last} · {ago(x.last_ts, now)}
          </span>
        </button>
      )}
      <div className={s.convActs}>
        <button type="button" aria-label="Rename" title="Rename" onClick={() => setRenaming(true)}>
          <Icon name="edit" size={13} />
        </button>
        <button
          type="button"
          aria-label="Delete"
          title="Delete — what you said is erased; what it already became in the product stays"
          onClick={() => window.confirm(`Delete “${x.title}”? What you said in it is erased; what it already became in the product — a requirement, a card — stays.`) && del.mutate()}
        >
          <Icon name="close" size={13} />
        </button>
      </div>
    </div>
  );
}

function Conversation({ draftKey, project, agent, room, session, seed, seededRef }: { draftKey: string; project: string; agent: string; room: boolean; session: string; seed: { text: string; n: number }; seededRef: { current: number } }) {
  const chat = useProductConversation(project, room, session);
  const composer = useRef<HTMLTextAreaElement>(null);
  const client = useQueryClient();
  // "Ask" on a requirement or a document starts the sentence here; the person finishes it.
  // The words left here when the person went to another conversation are put back.
  useEffect(() => {
    const box = composer.current;
    if (!box) return;
    box.value = drafts.get(draftKey) ?? "";
    if (box.value) box.style.height = `${Math.min(220, box.scrollHeight)}px`;
  }, [draftKey]);
  useEffect(() => {
    const box = composer.current;
    if (!seed.n || !box || seed.n === seededRef.current) return;
    seededRef.current = seed.n;
    // An unsent draft is kept; the start of the sentence goes after it.
    box.value = box.value.trim() ? `${box.value.replace(/\s+$/, "")}\n${seed.text}` : seed.text;
    drafts.set(draftKey, box.value);
    box.focus();
  }, [seed, seededRef, draftKey]);
  const attachments = useAttachments(project, room, session);
  const [dropping, setDropping] = useState(false);
  const [hint, setHint] = useState("");
  const thread = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const now = useNow();
  // The token travels with the click: it names exactly the proposal that was shown. THE CLICK HAS
  // AN ID OF ITS OWN (`message_id`, the core's #402): the answer is recorded as the reply to it, so
  // the sentence drawn here when the click returns is drawn once, and replaced by the recorded row
  // when the conversation is read again. The server sends no frame for it, so this is the only way
  // a person sees what their click came to before a reconnect.
  const answer = useMutation({
    mutationFn: (v: { yes: boolean; token: string; id: string }) => act("product_answer", { project, token: v.token, answer: v.yes ? "approve" : "reject", yes: true, message_id: v.id }),
    onMutate: () => chat.setStaged(null),
    onSuccess: (out, v) => {
      chat.note(out.message || "Done.", { answers: v.id });
      void client.invalidateQueries({ queryKey: ["product-act"] });
    },
    // A REFUSAL IS THE SERVER'S ANSWER; A GATEWAY OR A DROPPED CONNECTION IS NOT ONE. Only the
    // first is said as "Refused". For the others the answer may well have been recorded, so the
    // note says it is not known, and answers the click like any other: if the conversation, read
    // again, holds the recorded reply, that row replaces it.
    onError: (e, v) => {
      const refused = e instanceof Refusal && !isGatewayFailure(e);
      const said = (e as Error).message || "it did not say why";
      chat.note(refused ? said : `Whether your answer was recorded is not known: ${said}. The conversation will show it once it is read again.`, { answers: v.id, label: refused ? "Refused" : "Not confirmed" });
    },
  });

  // THE THREAD FOLLOWS ONLY A READER WHO IS AT ITS END. Where the reader stood is noted as they
  // scroll; a new message moves the view only from the end, and earlier messages put before the
  // first one keep the message being read where it was, by the height they added.
  // Only the reader's own scrolling clears `atEnd`: a scroll event while the page's own smooth
  // scroll is still running (`own`, until it gets there or ends) is not the reader leaving.
  const atEnd = useRef(true);
  const own = useRef(false);
  const seen = useRef({ first: "", height: 0 });
  useLayoutEffect(() => {
    const el = thread.current;
    if (!el) return;
    const first = chat.turns[0]?.id ?? "";
    const before = seen.current;
    const prepended = before.first !== "" && first !== before.first && chat.turns.some((t) => t.id === before.first);
    if (prepended) el.scrollTop += el.scrollHeight - before.height;
    else if (atEnd.current) {
      own.current = true;
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
    seen.current = { first, height: el.scrollHeight };
  }, [chat.turns, chat.presence.state]);

  useEffect(() => {
    const el = thread.current;
    const done = () => {
      own.current = false;
    };
    // The reader's own hands end the page's scroll and take over, as does its end.
    const kinds = ["scrollend", "wheel", "touchstart", "pointerdown", "keydown"];
    for (const k of kinds) el?.addEventListener(k, done, { passive: true });
    return () => {
      for (const k of kinds) el?.removeEventListener(k, done);
    };
  }, []);

  const send = () => {
    const box = composer.current;
    const text = box?.value.trim() ?? "";
    // A MESSAGE WAITS FOR ITS FILES: sent while one is still going up, it went without it, and the
    // file stayed in the box for a message nobody meant it for.
    const carried = attachments.ready();
    if (carried === null) {
      setHint("Wait for the files to finish sending.");
      return;
    }
    if (!text && !carried.length) return;
    // In the room the role answers what names it; a message from this box is meant for it.
    const said = room && !/(^|[^\w@])@(po|product)(?!\w)/i.test(text) ? `@po ${text}`.trim() : text;
    if (chat.say(said, carried, { page: "product", project })) {
      if (box) {
        box.value = "";
        box.style.height = "";
      }
      drafts.delete(draftKey);
      attachments.clear();
      setHint("");
      void client.invalidateQueries({ queryKey: ["product-act", "product_sessions", project] });
    } else {
      toast.alarm("Not sent", "The conversation is reconnecting — try again in a moment.");
    }
  };

  const link = useLive((st) => st.product);
  const productEnded = useLive((st) => st.productEnded);

  return (
    <main
      className={s.chat}
      data-dropping={dropping || undefined}
      onDragOver={(e) => {
        // Only files are dropped here; the box shows it will take them while they are held over it.
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false);
      }}
      onDrop={(e) => {
        setDropping(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        attachments.attach(e.dataTransfer.files);
      }}
    >
      <header className={s.chatHead}>
        <h1>{room ? "Project room" : "Your conversation"}</h1>
        <span className={s.scope}>{room ? "Shared" : "Private"}</span>
        {/* The page's own session first: a conversation the server ended, or one out of reconnect
            attempts, is said as that. Anything else is the role's presence (PresenceLine), which
            also says "connecting…" while the socket reopens. */}
        {link === "ended" || link === "offline" ? (
          <span className={s.presence} data-state="offline" role="status">
            {link === "ended" ? endedWord(productEnded) : "offline"}
          </span>
        ) : (
          <PresenceLine presence={chat.presence} agent={agent} />
        )}
      </header>
      <div
        className={s.thread}
        ref={thread}
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          const left = el.scrollHeight - el.scrollTop - el.clientHeight;
          if (own.current) {
            if (left < 1) own.current = false;
            return;
          }
          atEnd.current = left < 40;
        }}
      >
        {chat.refusal && <Note tone="alarm">{chat.refusal}</Note>}
        {chat.earlier && (
          <button type="button" className={s.earlier} onClick={chat.loadEarlier}>
            Earlier messages
          </button>
        )}
        {!chat.ready && !chat.turns.length ? (
          <div className={s.loading}>
            <Skeleton w="60%" h={40} />
            <Skeleton w="45%" h={40} style={{ alignSelf: "flex-end" }} />
          </div>
        ) : !chat.turns.length ? (
          <Empty agent={agent} room={room} onPick={(t) => { if (composer.current) { composer.current.value = t; drafts.set(draftKey, t); composer.current.focus(); } }} />
        ) : (
          chat.turns.map((t) => <Bubble key={t.id} t={t} agent={agent} now={now} />)
        )}
        {(chat.presence.state === "thinking" || chat.presence.state === "answering") && !(chat.presence.ahead > 0) && (
          <div className={s.typing} aria-label={`${agent} is answering`}>
            <i />
            <i />
            <i />
          </div>
        )}
        {chat.staged && (
          <div className={s.staged} role="group" aria-label="Waiting for your answer">
            <span>Waiting for your answer</span>
            <div>
              <Button tier="primary" size="sm" onClick={() => answer.mutate({ yes: true, token: chat.staged!.token, id: newSession() })}>
                {chat.staged.approve}
              </Button>
              <Button size="sm" onClick={() => answer.mutate({ yes: false, token: chat.staged!.token, id: newSession() })}>
                {chat.staged.reject}
              </Button>
            </div>
          </div>
        )}
      </div>
      <form
        className={s.composer}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {!!attachments.files.length && (
          <ul className={s.files} aria-label="Files for this message">
            {attachments.files.map((f) => (
              <li key={f.key} data-status={f.status}>
                {f.preview ? <img src={f.preview} alt="" className={s.thumb} /> : <Icon name="file" size={13} />}
                <span className={s.fileName}>{f.name}</span>
                <span className={s.fileState}>{f.status === "sending" ? "sending…" : f.status === "refused" ? `not sent: ${f.why}` : bytes(f.size)}</span>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => attachments.remove(f.key)}>
                  <Icon name="close" size={11} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <label htmlFor="say" className="sr-only">
          Message {agent}
        </label>
        <textarea
          id="say"
          ref={composer}
          rows={1}
          placeholder={room ? `Message the room — ${agent} answers what names it` : `Ask ${agent} anything about the product`}
          onInput={(e) => {
            const el = e.currentTarget;
            if (el.value) drafts.set(draftKey, el.value);
            else drafts.delete(draftKey);
            el.style.height = "";
            el.style.height = `${Math.min(220, el.scrollHeight)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              attachments.attach(Array.from(e.clipboardData.files, (f, n) => named(f, n)));
            }
          }}
        />
        <div className={s.composerRow}>
          <button type="button" className={s.clip} onClick={() => picker.current?.click()} aria-label="Attach files">
            <Icon name="paperclip" size={15} />
          </button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) attachments.attach(e.target.files);
              e.target.value = "";
            }}
          />
          <span className={s.hint} role="status">
            {hint && attachments.files.some((f) => f.status === "sending") ? hint : "Enter sends · Shift+Enter for a new line · drop files here"}
          </span>
          <button type="submit" className={s.send} aria-label="Send">
            <Icon name="send" size={15} />
          </button>
        </div>
      </form>
    </main>
  );
}

function Bubble({ t, agent, now }: { t: Turn; agent: string; now: number }) {
  return (
    <div className={s.bubble} data-who={t.mine ? "me" : t.who} data-sending={t.sending || undefined} data-refused={t.label === "Refused" || undefined}>
      {!t.mine && (
        <span className={s.speaker}>
          {t.who === "agent" ? agent : t.speaker || "someone"}
          {t.label ? ` · ${t.label}` : ""}
        </span>
      )}
      {t.who === "agent" ? <Markdown>{t.text}</Markdown> : t.text ? <p>{t.text}</p> : null}
      {!!t.attachments?.length && (
        <ul className={s.files} aria-label="Files">
          {t.attachments.map((a, i) => (
            <li key={a.id ?? i}>
              {a.url ? <img src={a.url} alt="" className={s.thumb} /> : <Icon name="file" size={13} />}
              <span className={s.fileName}>{a.name ?? a.id}</span>
              {a.size ? <span className={s.fileState}>{bytes(a.size)}</span> : null}
            </li>
          ))}
        </ul>
      )}
      <span className={s.when}>{t.refused ? `Not delivered — ${t.refused}` : t.sending ? "sending…" : t.receipt ? `${ago(t.ts, now)} · ${t.receipt}` : ago(t.ts, now)}</span>
    </div>
  );
}

function Empty({ agent, room, onPick }: { agent: string; room: boolean; onPick: (t: string) => void }) {
  const ideas = ["What is being built right now?", "What is waiting on me?", "What did we ship last week?"];
  return (
    <div className={s.empty}>
      <p>
        {room ? "Nobody has said anything in the room yet." : `Ask ${agent} about the product in your own words — what is being built, what shipped, what you need next.`}
      </p>
      <div className={s.ideas}>
        {ideas.map((i) => (
          <button key={i} type="button" onClick={() => onPick(i)}>
            {i}
          </button>
        ))}
      </div>
    </div>
  );
}

function Requirements({ project, onAsk }: { project: string; onAsk: (n: number, title: string) => void }) {
  const client = useQueryClient();
  const read = useAct<{ requirements?: Requirement[]; findings?: { level?: string; message?: string; path?: string }[] }>("product_requirements", project);
  const write = useMutation({
    mutationFn: (v: { name: string; number: number; reason?: string }) => act(v.name, { project, number: String(v.number), yes: true, ...(v.reason ? { reason: v.reason } : {}) }),
    onSuccess: (out) => {
      toast.ok("Done", out.message);
      void client.invalidateQueries({ queryKey: ["product-act"] });
    },
    onError: (e) => toast.alarm("Not done", (e as Error).message),
  });
  if (read.isPending) return <Skeleton w="100%" h={120} />;
  const reqs = read.data?.data?.requirements;
  if (!reqs) return <Note tone="alarm">{read.data?.message || (read.error as Error | null)?.message || "The requirements could not be read."}</Note>;
  if (!reqs.length) return <Note>Nothing is written down yet. Say what you need in the conversation and it is drafted for you to confirm.</Note>;
  return (
    <ol className={s.reqs}>
      {reqs.map((r) => (
        <li key={r.number} className={s.req} data-status={r.status}>
          <div className={s.reqHead}>
            <span className={s.reqNo}>{r.number}</span>
            <b>{r.title}</b>
          </div>
          <p className={s.sub}>
            <span className={s.reqState} data-status={r.status}>
              {r.status}
            </span>
            {r.came_from_the_code ? " · read from the code — not a promise until someone accepts it" : ""}
            {r.asked_by && r.asked_by !== "unrecorded" ? ` · asked by ${r.asked_by}` : ""}
            {r.date ? ` · ${r.date}` : ""}
          </p>
          {!!r.unfiled?.length && <p className={s.warn}>Not filed by the last breakdown: {r.unfiled.join(" · ")}</p>}
          <div className={s.reqActs}>
            <Button size="sm" tier="quiet" onClick={() => onAsk(r.number, r.title)}>
              Ask
            </Button>
            {r.status === "accepted" ? (
              <Button size="sm" onClick={() => window.confirm(`File the units of work for requirement ${r.number} onto the board?`) && write.mutate({ name: "product_break_down", number: r.number })}>
                Break down…
              </Button>
            ) : r.status !== "dropped" ? (
              <>
                <Button size="sm" tier="primary" onClick={() => window.confirm(`Accept requirement ${r.number}? The factory defends an accepted requirement from then on.`) && write.mutate({ name: "product_accept", number: r.number })}>
                  Accept
                </Button>
                <Button
                  size="sm"
                  tier="quiet"
                  onClick={() => {
                    const why = window.prompt(`Why drop requirement ${r.number}? (kept with it)`);
                    if (why) write.mutate({ name: "product_drop", number: r.number, reason: why });
                  }}
                >
                  Drop
                </Button>
              </>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Agenda({ project }: { project: string }) {
  const read = useAct<{ items?: Record<string, string>[]; about?: string; empty?: string }>("product_agenda", project);
  if (read.isPending) return <Skeleton w="100%" h={80} />;
  const d = read.data?.data;
  if (!d?.items) return <Note tone="alarm">{read.data?.message || "What is owed could not be read just now."}</Note>;
  return (
    <>
      {d.about && <p className={s.about}>{d.about}</p>}
      {!d.items.length ? (
        <Note>{d.empty || "Nothing is waiting on you here."}</Note>
      ) : (
        <ol className={s.reqs}>
          {d.items.map((i, n) => (
            <li key={n} className={s.req}>
              <b>{i.what || i.said}</b>
              <p className={s.sub}>
                {i.said} · {i.when || i.since}
              </p>
              <span className={s.reqState} data-status={i.direction === "owed" ? "accepted" : "proposed"}>
                {i.chip || i.direction}
              </span>
              {i.card && (
                <Link to="/p/$project/board" params={{ project }} search={{ card: String(i.card) }}>
                  #{i.card}
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/** "Being built" is said of a card a job holds on the floor, not of one that merely has the `started`
 *  signal; a card in In progress with no job says so, and over a floor nobody could read neither is said. */
const sameRef = (a: string | null | undefined, b: string | null | undefined) => String(a).replace(/^#/, "") === String(b).replace(/^#/, "");

function building(c: { ref: string; column: string }, floor: ReturnType<typeof useJobsRead>, project: string) {
  // Only a list the engine answered just now is said as fact: a kept one may have changed (it is marked stale).
  if (floor.state !== "current" || floor.refused) return "";
  if (floor.jobs.some((j) => sameRef(j.issue, c.ref) && holdsLine(j, project))) return " · being built";
  return c.column.trim().toLowerCase() === "in progress" ? " · no work running" : "";
}

function Cards({ project, card, walk = "", onLeave = () => {} }: { project: string; card?: string; walk?: string; onLeave?: () => void }) {
  const read = useAct<{ cards?: { ref: string; title: string; column: string; started?: boolean; opened_by_product?: string }[] | null }>("product_board", project);
  const client = useQueryClient();
  // Which card a job holds is the floor's to say: a product credential is not asked for it, and
  // its cards say neither "being built" nor that the floor could not be read (#247).
  const floor = useJobsRead(useScope().floor);
  const [opened, setOpened] = useState<string | null>(card ?? null);
  const [linked, setLinked] = useState(card);
  if (card !== linked) {
    setLinked(card);
    if (card) setOpened(card);
  }
  const look = useMutation({
    mutationFn: (name: string) => act(name, { project }),
    onSuccess: (out) => toast.info("The product role", out.message),
    onError: (e) => toast.alarm("Not read", (e as Error).message),
  });
  if (opened) {
    return (
      <>
        {walk === opened && <PreviewWalk project={project} card={opened} />}
        <ProductCard
          key={opened}
          project={project}
          cardRef={opened}
          onBack={() => {
            setOpened(null);
            onLeave();
          }}
        />
      </>
    );
  }
  if (read.isPending) return <Skeleton w="100%" h={80} />;
  const cards = read.data?.data?.cards;
  return (
    <>
      <div className={s.looks}>
        <Button size="sm" busy={look.isPending && look.variables === "product_triage"} onClick={() => look.mutate("product_triage")}>
          Triage the board
        </Button>
        <Button size="sm" tier="quiet" busy={look.isPending && look.variables === "product_pending"} onClick={() => look.mutate("product_pending")}>
          What is waiting on me
        </Button>
        <Link to="/p/$project/board" params={{ project }} className={s.whole}>
          The whole board
        </Link>
      </div>
      {/* THE THREE ANSWERS, AS THREE THINGS: a board not read, a board read and empty, the list. */}
      {!cards ? (
        <Note tone="alarm">{read.error instanceof Error ? read.error.message : read.data?.message || "The board could not be read just now."}</Note>
      ) : !cards.length ? (
        <Note>No open cards.</Note>
      ) : (
        <>
          {floor.state === "kept" && !floor.refused ? <JobsStale read={floor} /> : null}
          {floor.state === "never" || floor.refused ? <Note tone="alarm">Whether a card is being built could not be read: {floor.why || "this session may not read the floor"}</Note> : null}
        <ol className={s.reqs}>
          {cards.map((c) => (
            <li key={c.ref} className={s.req}>
              <button type="button" className={s.cardOpen} onClick={() => setOpened(c.ref)}>
                {/* The spaces are part of the button's name: without them it is read "#7Export…". */}
                <span className={s.reqHead}>
                  <span className={s.reqNo}>#{c.ref}</span> <b>{c.title}</b>
                </span>{" "}
                <span className={s.sub}>
                  {c.column}
                  {building(c, floor, project)}
                  {c.opened_by_product ? " · opened from a conversation" : ""}
                </span>
              </button>
            </li>
          ))}
        </ol>
        </>
      )}
      <button type="button" className={s.refresh} onClick={() => void client.invalidateQueries({ queryKey: ["product-act", "product_board", project] })}>
        Read the cards again
      </button>
    </>
  );
}
