// The product owner's room: talk to the product role in plain words, see what was written down,
// what waits on you, the documents it reads, the cards being built, and the system it knows. The
// conversation is the page (#225); the rest opens beside it, one view at a time, when asked for.
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { act } from "../../api/actions";
import { noAnswer } from "../../api/http";
import { q } from "../../api/queries";
import { useRoomAllowed, useRoomMay } from "../../api/roomMay";
import { useScope } from "../../api/scope";
import { landingLine } from "../../app/lines";
import { sayNotDone } from "../../app/notDone";
import { Refused } from "../../app/Refused";
import type { ActResult } from "../../api/types";
import { newSession, type Presence, type Readers, useProductConversation, type Turn } from "../../live/productSocket";
import { askedOn, lineOf, refOf } from "../../live/asked";
import { conversationKey, forgetUnsent, moveUnsent, unsentIn, unsentKeys } from "../../live/unsent";
import { Answer } from "./Answer";
import { buttonOf, settled, useAnswer, useAnswers } from "./answers";
import { type Ask, AskStrip } from "./AskStrip";
import { isFilesPlaceholder, withoutSignOff } from "./bubbleText";
import { endedWord } from "../../live/gate";
import { useLive } from "../../live/status";
import { ago, useNow } from "../../live/clock";
import { JobsStale } from "../../live/JobsStale";
import { holdsLine, useJobsRead } from "../../live/jobsRead";
import { Button, Dot, Note, Skeleton } from "../../ui/Button";
import { Dictate, DictationSaid } from "../../ui/Dictate";
import { Icon } from "../../ui/Icon";
import { Markdown } from "../../ui/Markdown";
import { toast } from "../../ui/toast";
import { useDictation } from "../../ui/useDictation";
import { bytes, filesKey, named, useAttachments } from "./attachments";
import type { Filed } from "../requirements/requirements";
import { AskInPlace } from "./AskInPlace";
import { focusLost } from "../../ui/returnFocus";
import { useQuestion } from "./useQuestion";
import { ProductCard } from "./ProductCard";
import { SentFiles, type Where } from "./SentFiles";
import { useReports } from "./reports";
import { PreviewWalk } from "./PreviewWalk";
import { addressNow, pageContext } from "./pageContext";
import { SystemMap } from "./SystemMap";
import { useMaySettle } from "./agendaMay";
import { type AgendaItem, WaitingProposals } from "./WaitingProposals";
import { documentCounts, useDocuments } from "./documents";
import { ConversationFiles } from "./ConversationFiles";
import { ProductDocuments } from "./ProductDocuments";
import { PresenceLine } from "./PresenceLine";
import { asPanel, fitNow, keep, kept, KEPT, keptWidth, PANEL, PANEL_TITLE, PANEL_TITLE_KEY, useFit, useRoomTop, VIEWS, widest, type Fit, type PanelId } from "./frame";
import { ResizeHandle } from "./ResizeHandle";
import { useWords } from "../../api/words";
import s from "./product.module.css";

interface Requirement {
  number: number;
  title: string;
  status: string;
  asked_by?: string;
  date?: string;
  came_from_the_code?: boolean;
  evidence?: string;
  filed?: Filed;
  /** The requirements this one replaced that are left with none in force if it is dropped. */
  replaced_numbers?: number[];
}

/** How old the room's count read of the agenda may be for For you's first opening to take it as its own,
 *  compared when the view opens, never on a timer: an older one is read again. */
const ROOM_READ_SHARED_MS = 60_000;

type Read<T> = UseQueryResult<ActResult & { data?: T }>;

/** A view is read again each time it is opened, and shows what it held until the answer lands (the
 *  core's page read a tab whenever it was opened). Never on a clock. The agenda is no exception: the
 *  room's count read is its first opening's read (the view opened beside it does not ask twice), and
 *  every opening after that reads again, as the core's tab opening did. `onMount` is for the
 *  first: a read never made is still made. */
const useAct = <T,>(name: string, project: string, extra: Record<string, unknown> = {}, onMount: boolean | ((read: { state: { dataUpdatedAt: number } }) => boolean) = true): Read<T> =>
  useQuery({
    queryKey: ["product-act", name, project, extra],
    queryFn: () => act(name, { project, ...extra }, { reads: true }) as Promise<ActResult & { data?: T }>,
    enabled: Boolean(project),
    staleTime: 0,
    refetchOnMount: typeof onMount === "function" ? (query) => onMount(query) : onMount,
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

/** The draft of a conversation, or "" where nothing but blanks was typed. */
const draftIn = (key: string) => (drafts.get(key) ?? "").trim();

/** Puts words in the message box. An unsent draft is kept, and they go after it. */
function addTo(box: HTMLTextAreaElement, draftKey: string, text: string) {
  box.value = box.value.trim() ? `${box.value.replace(/\s+$/, "")}\n${text}` : text;
  box.style.height = "";
  box.style.height = `${Math.min(220, box.scrollHeight)}px`;
  drafts.set(draftKey, box.value);
  box.focus();
}

/** Words as the room takes them: there the role answers what names it, and what a person writes in the
 *  message box is meant for it. */
const forRoom = (text: string) => (/(^|[^\w@])@(po|product)(?!\w)/i.test(text) ? text : `@po ${text}`.trim());

/** Why nothing is sent from a conversation the server did not open as the person's own. */
const ONLY_THE_ROOM = "this browser can only write to the project room";

/** A conversation's id, as the page mints one and the server takes one. */
const SESSION_ID = /^[a-z0-9]{4,24}$/;

/** The person's own conversations that hold what only this page has, the last to begin first: a draft,
 *  or a message the server has not confirmed. The server lists a conversation once something was said in
 *  it, so for one just started this is the only way back to it. The room and the first conversation have
 *  no id and are always listed. */
function heldHere(project: string): string[] {
  const own = conversationKey(project, false, "");
  const keys = new Set([...unsentKeys(), ...[...drafts.keys()].filter(draftIn)]);
  return [...keys]
    .filter((key) => key.startsWith(own))
    .map((key) => key.slice(own.length))
    .filter((id) => SESSION_ID.test(id))
    .reverse();
}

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
  const fit = useFit();
  const [room, setRoom] = useState(() => localStorage.getItem("bf.prod.room") !== "0");
  // A conversation belongs to one product, so the one left open is remembered per product.
  const keptSession = `bf.prod.session.${project}`;
  const [session, setSession] = useState(() => localStorage.getItem(keptSession) ?? "");
  // THE CONVERSATION IS THE PAGE (#225). The conversations sit beside it where the screen is wide,
  // unless the person hid them, which is remembered; narrower, they are a drawer opened on request.
  const [docked, setDocked] = useState(() => kept(KEPT.rail) !== "0");
  const [drawer, setDrawer] = useState(false);
  const railShown = fit === "wide" ? docked : drawer;
  // One view of the product at a time, closed until asked for. The one left open is opened again
  // on the next visit, except on a phone, where it would cover the conversation the person came to.
  // A card a link named (#248) is opened in the Cards view, on a phone too: it is what was asked for.
  const [panel, setPanel] = useState<PanelId | "">(() => (card ? "cards" : fitNow() === "phone" ? "" : asPanel(kept(KEPT.panel))));
  const [width, setWidth] = useState(keptWidth);
  const [roomWidth, setRoomWidth] = useState(0);
  // A link followed while the room is already open names another card.
  const [linked, setLinked] = useState(card);
  // The card a For you item opened, until a link names another. `n` is the nth time one was
  // opened, so the same card asked for again is opened again.
  const [asked, setAsked] = useState<{ ref: string; n: number } | null>(null);
  // The requirement a For you item opened, until a view is opened from its button.
  const [settling, setSettling] = useState(0);
  if (card !== linked) {
    setLinked(card);
    setAsked(null);
    if (card) {
      setPanel("cards");
      setDrawer(false);
    }
  }
  // THE WALK INTO THE PREVIEW IS TAKEN ONCE: the address forgets it at once and keeps the card, so
  // Back from the preview lands on the card and does not walk in again.
  // The projects whose For you has been opened and closed: its next opening reads again.
  const agendaSeen = useRef<Set<string>>(new Set());
  const [walk, setWalk] = useState(() => (preview && card ? card : ""));
  useEffect(() => {
    if (preview) onCardAddress?.(card);
  }, [preview, card, onCardAddress]);
  // How many times the first conversation was erased while open: its key, so it opens empty.
  const [erased, setErased] = useState(0);
  const [seed, setSeed] = useState<{ text: string; n: number }>({ text: "", n: 0 });
  // The newest "Ask" start already put in a box, per page: a conversation opened again does not take it twice.
  const seeded = useRef(0);
  const sessions = useAct<{ sessions?: SessionRow[]; room?: { text?: string; ts?: string }; agent?: string; keyed?: boolean }>("product_sessions", project);
  const agenda = useAct<{ items?: Record<string, string>[] }>("product_agenda", project);
  const agent = sessions.data?.data?.agent || "the product role";
  // WHO READS THE CONVERSATION ON SCREEN IS THE SERVER'S TO SAY, never worked out from the one that was
  // asked for: to a browser it cannot tell from another, it opens the project's room. Its word comes
  // with the conversation, and is that one's alone; its list says whether this browser has any of its own.
  const at = `${project}:${room ? "#room" : session}`;
  const [told, setTold] = useState<{ at: string; reads: Readers }>({ at: "", reads: "" });
  const onReads = useCallback((at: string, reads: Readers) => setTold({ at, reads }), []);
  const reads = told.at === at ? told.reads : "";
  const keyed = sessions.data?.data?.keyed;
  const own = room || !reads ? keyed : reads === "own";
  const roomRef = useRef<HTMLDivElement>(null);
  useRoomTop(roomRef);
  // Where focus goes once the next render has drawn what it is going to: the panel's title as it
  // opens, the control that opened it as it closes, the message box once a conversation is picked.
  const focusNext = useRef<string>("");
  // Asks for one more render, so a focus wanted while nothing else changed is still given.
  const [, setFocusTick] = useState(0);

  useEffect(() => localStorage.setItem("bf.prod.room", room ? "1" : "0"), [room]);
  useEffect(() => localStorage.setItem(keptSession, session), [keptSession, session]);
  useLayoutEffect(() => {
    const el = roomRef.current;
    if (!el) return;
    const measure = () => setRoomWidth(el.clientWidth);
    measure();
    const seen = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    seen?.observe(el);
    return () => seen?.disconnect();
  }, []);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = "";
    document.querySelector<HTMLElement>(target)?.focus();
  });

  const max = widest(roomWidth || PANEL.max + 420, fit === "wide" && docked ? RAIL_WIDTH : 0);
  const shownWidth = Math.min(width, max);

  const openPanel = (id: PanelId) => {
    if (panel === id) return closePanel();
    setSettling(0);
    setPanel(id);
    keep(KEPT.panel, id);
    setDrawer(false);
    focusNext.current = "#product-panel-title";
  };
  function closePanel() {
    if (!panel) return;
    focusNext.current = `[data-panel="${panel}"]`;
    setPanel("");
    keep(KEPT.panel, "");
  }
  const toggleRail = () => {
    if (fit === "wide") {
      keep(KEPT.rail, docked ? "0" : "1");
      setDocked(!docked);
      focusNext.current = docked ? "#product-rail-toggle" : "#product-rail-hide";
      return;
    }
    focusNext.current = drawer ? "#product-rail-toggle" : "#product-rail [aria-current]";
    setDrawer(!drawer);
  };
  const pick = (shared: boolean, id: string) => {
    setRoom(shared);
    if (!shared) setSession(id);
    if (fit !== "wide") {
      setDrawer(false);
      focusNext.current = "#say";
    }
  };
  // "Ask" lands on the conversation, so the filled message box is the one the person sees: a sheet
  // over it on a phone is closed first.
  const prefill = (text: string) => {
    if (fit === "phone") setPanel("");
    setSeed((st) => ({ text, n: st.n + 1 }));
  };
  // What only starts a sentence in the message box is offered to who may send it (#335).
  const maySay = useRoomAllowed(project, "product_say");

  // EACH PENDING ITEM OPENS WHERE IT IS ANSWERED (ADR-0055 D11): the card it is about, in the
  // Cards view, or the conversation it was asked in, with the cursor in its box. Where the server
  // says "own" it names which of the person's conversations ("" is the first); an id the page would
  // not mint opens none it names. A row that cannot say where keeps the conversation open. The one
  // already open is not opened again (a conversation is keyed by it, and reopening clears it).
  const openCard = (ref: string) => {
    setAsked((a) => ({ ref, n: (a?.n ?? 0) + 1 }));
    setPanel("cards");
    setDrawer(false);
  };
  // A requirement is accepted or dropped on its own row, in the Requirements view.
  const openRequirement = (number: number) => {
    setSettling(number);
    setPanel("reqs");
  };
  const openTalk = (at: string, id: string) => {
    if (at === "room") setRoom(true);
    else if (at === "own") {
      setRoom(false);
      setSession(SESSION_ID.test(id) ? id : "");
    }
    setDrawer(false);
    // A phone's panel lies over the conversation: a conversation opened under it is one nobody sees.
    if (fit === "phone") setPanel("");
    focusNext.current = "#say";
    setFocusTick((n) => n + 1);
  };

  const list = sessions.data?.data?.sessions;
  const open = list?.find((x) => x.session === session);
  const first = list?.find((x) => !x.session);
  const title = room ? "Project room" : !session ? first?.title || "Your first conversation" : open ? open.title || "Untitled conversation" : "New conversation";
  const drawerOpen = drawer && fit !== "wide";
  const sheet = Boolean(panel) && fit === "phone";

  return (
    // Escape closes the nearest thing that was opened, where the person is: the drawer from inside
    // it, the panel from inside it or from its switch. A field that answers Escape itself (a name
    // being written) says so first, and nothing else closes.
    <div
      ref={roomRef}
      className={s.room}
      data-fit={fit}
      role="presentation"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        const at = e.target as HTMLElement;
        if (drawerOpen && at.closest("#product-rail")) toggleRail();
        else if (panel && (at.closest("#product-panel") || at.closest("[data-panel]"))) closePanel();
        else return;
        e.preventDefault();
      }}
    >
      {/* The page's first heading is the conversation's, which is out of reach under a drawer or a sheet: the
          page has one still (#318). */}
      {(drawerOpen || sheet) && <h1 className="sr-only">Room</h1>}
      {railShown && (
        <Rail
          project={project}
          agent={agent}
          room={room}
          session={session}
          sessions={sessions}
          reads={reads}
          own={own}
          fit={fit}
          onPick={pick}
          onNew={() => pick(false, newSession())}
          onHide={toggleRail}
          onGone={(id) => {
            // What was half typed in a conversation does not outlive it, open or not, nor what waits to be sent.
            drafts.delete(`${project}:${id}`);
            forgetUnsent(conversationKey(project, false, id));
            if (session !== id) return;
            // The one kept is forgotten wherever it was deleted from, the room included: a kept id
            // the server has erased would open later as a conversation nobody can find in the list.
            setSession("");
            // The first conversation has no id to change: it is opened again, empty, under a new key.
            // The room open beside it is not the one erased, and is not opened again.
            if (!id && !room) setErased((n) => n + 1);
          }}
        />
      )}
      {drawerOpen && <div className={s.scrim} aria-hidden="true" onClick={toggleRail} />}

      <Conversation
        key={`${at}:${erased}`}
        draftKey={at}
        project={project}
        keyed={keyed}
        onReads={onReads}
        onRoom={() => openTalk("room", "")}
        agent={agent}
        room={room}
        session={session}
        title={title}
        seed={seed}
        seededRef={seeded}
        covered={sheet}
        inert={drawerOpen || sheet}
        lead={
          !(fit === "wide" && docked) && (
            <Button id="product-rail-toggle" tier="quiet" icon="sidebar" aria-label="Show the conversations" aria-expanded={railShown} aria-controls="product-rail" onClick={toggleRail} />
          )
        }
        tools={<PanelSwitch project={project} panel={panel} agenda={agenda} onOpen={openPanel} />}
      />

      {panel && (
        <aside id="product-panel" className={s.panel} aria-labelledby="product-panel-title" style={{ width: fit === "phone" ? undefined : shownWidth }} inert={drawerOpen}>
          {fit !== "phone" && <ResizeHandle width={shownWidth} max={max} onWidth={setWidth} onDone={(w) => keep(KEPT.width, String(w))} />}
          <div className={s.panelHead}>
            {fit === "phone" && <Button tier="quiet" icon="arrowLeft" aria-label="Back to the conversation" onClick={closePanel} />}
            <h2 id="product-panel-title" tabIndex={-1} data-focus-key={PANEL_TITLE_KEY}>
              {PANEL_TITLE[panel]}
            </h2>
            {fit !== "phone" && <Button tier="quiet" icon="close" aria-label="Close the panel" className={s.panelClose} onClick={closePanel} />}
          </div>
          <div className={s.panelBody}>
            {panel === "you" && <Agenda project={project} agent={agent} seen={agendaSeen} onCard={openCard} onTalk={openTalk} onRequirement={openRequirement} />}
            {panel === "reqs" && (
              <>
                <ProductStatus project={project} />
                {/* Offered whatever the read below came to: the page says why it cannot list them. */}
                <Link to="/p/$project/product/requirements" params={{ project }} className={s.allReqs}>
                  <Icon name="requirements" size={14} />
                  All requirements, with filters
                </Link>
                <Requirements project={project} at={settling} onAsk={maySay ? (n, t) => prefill(`About requirement ${n} (${t}): `) : undefined} />
              </>
            )}
            {panel === "cards" && (
              <Cards
                key={asked?.n ?? 0}
                project={project}
                card={asked?.ref ?? card}
                walk={walk}
                onLeave={() => {
                  setWalk("");
                  onCardAddress?.(undefined);
                }}
                // A report is said in the conversation, which a phone's sheet covers: the sheet closes
                // as the line lands, as it does for "Ask", and the focus goes back to its switch.
                onSaid={() => {
                  if (fit === "phone") closePanel();
                }}
              />
            )}
            {panel === "docs" && (
              <>
                <ConversationFiles project={project} room={room} session={session} agent={agent} />
                <ProductDocuments project={project} onAsk={maySay ? (p) => prefill(`About ${p}: `) : undefined} />
              </>
            )}
            {panel === "system" && <SystemMap project={project} />}
          </div>
        </aside>
      )}
    </div>
  );
}

interface SessionRow {
  session: string;
  title: string;
  last: string;
  last_ts: string;
}

/** The docked rail's width; the panel's widest leaves the conversation its room beside it. */
const RAIL_WIDTH = 264;

/** The status sentence about what the product knows, at the head of its requirements. */
function ProductStatus({ project }: { project: string }) {
  const status = useAct<{ requirements?: number }>("product_status", project);
  // A refused read says the server's sentence, never nothing (E18).
  if (status.error) return <Note tone="alarm">{status.error.message || "The product's status could not be read."}</Note>;
  if (!status.data?.message) return null;
  return (
    <div className={s.status}>
      <Markdown>{status.data.message}</Markdown>
    </div>
  );
}

/** The switch for the product's views, in the conversation's head. For you first, with what waits
 *  for the person counted; the others are named, and drop their words where the head is narrow. */
function PanelSwitch({ project, panel, agenda, onOpen }: { project: string; panel: PanelId | ""; agenda: Read<{ items?: Record<string, string>[]; unread?: string }>; onOpen: (id: PanelId) => void }) {
  const items = agenda.data?.data?.items;
  // Counted is what this person may answer: what they can only read is in the view, and is not waiting for them.
  const settle = useMaySettle(project, items ?? []);
  const whose = (items ?? []).map(settle);
  const asking = agenda.isPending || whose.includes("unknown");
  // The agenda could not be read, or what this person may do could not: there is no count to give. Where the
  // server lists and says the parked cards could not be read (`partial`), the count stays what was listed
  // and the mark and the server's sentence stand beside it, so the button keeps its name "For you N waiting".
  const unread = !asking && (!items || whose.includes("failed"));
  const said = agenda.data?.data?.unread;
  const partial = !!items && typeof said === "string" && said !== "";
  const count = whose.filter((state) => state === "allowed").length;
  // What each view holds, said on its button; a read that failed says nothing, never 0. These are the
  // views' own reads, so opening a view does not ask twice.
  const reqs = useAct<{ requirements?: unknown[] }>("product_requirements", project).data?.data?.requirements;
  const docs = documentCounts(useDocuments(project).data);
  // `badge` is what is seen beside the name; `rest` the words that follow it in the button's name, so the
  // name holds what is seen ("Requirements 3 written down", as "For you 2 waiting" does).
  const held: Partial<Record<PanelId, { badge: string; rest: string; unread?: boolean }>> = {
    ...(reqs ? { reqs: { badge: String(reqs.length), rest: "written down" } } : {}),
    ...(docs ? { docs: { badge: String(docs.read), rest: `read${docs.unread ? `, ${docs.unread} could not be read` : ""}`, unread: docs.unread > 0 } } : {}),
  };
  // The panel is drawn only while open: a closed one is not named as what the buttons control.
  const controls = panel ? "product-panel" : undefined;
  return (
    <nav className={s.panelSwitch} aria-label="The product">
      <button type="button" className={`${s.pbtn} ${s.forYou}`} data-panel="you" data-waiting={count > 0 || undefined} aria-pressed={panel === "you"} aria-controls={controls} title={partial ? said : undefined} onClick={() => onOpen("you")}>
        {unread || partial ? <Icon name="alert" size={14} /> : <Dot tone={count ? "alarm" : "idle"} />}
        <span className={s.lbl}>For you</span>
        {asking ? (
          <>
            <Skeleton w={12} h={10} />
            <span className="sr-only">: reading what waits</span>
          </>
        ) : unread ? (
          <span className="sr-only">: what waits could not be read</span>
        ) : (
          <>
            {/* The space keeps the name "For you 2 waiting": a name runs inline words together. */}{" "}
            <b>{count}</b>
            <span className="sr-only"> waiting</span>
          </>
        )}
      </button>
      {VIEWS.map((v) => {
        const has = held[v.id];
        return (
          <button key={v.id} type="button" className={s.pbtn} data-panel={v.id} title={has ? `${v.label}: ${has.badge} ${has.rest}` : v.label} aria-pressed={panel === v.id} aria-controls={controls} onClick={() => onOpen(v.id)}>
            <Icon name={v.icon} size={16} />
            <span className={s.lbl}>{v.label}</span>
            {has && (
              <>
                {" "}
                <b className={s.pcount} data-unread={has.unread || undefined}>
                  {has.badge}
                </b>
                {" "}
                <span className="sr-only">{has.rest}</span>
              </>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/** The conversations: the project's room, then the person's own. Docked beside the conversation on
 *  a wide screen, a drawer over it on a narrower one, a sheet on a phone. */
function Rail({
  project,
  agent,
  room,
  session,
  sessions,
  reads,
  own,
  fit,
  onPick,
  onNew,
  onHide,
  onGone,
}: {
  project: string;
  agent: string;
  room: boolean;
  session: string;
  sessions: Read<{ sessions?: SessionRow[]; room?: { text?: string; ts?: string } }>;
  /** Who reads the conversation open, once the server has said. */
  reads: Readers;
  /** Whether this browser has conversations of its own, once the server has said. */
  own?: boolean;
  fit: Fit;
  onPick: (shared: boolean, id: string) => void;
  onNew: () => void;
  onHide: () => void;
  onGone: (id: string) => void;
}) {
  const now = useNow();
  const said = sessions.data?.data?.room;
  const [find, setFind] = useState("");
  const all = sessions.data?.data?.sessions ?? [];
  const first = all.find((x) => !x.session);
  const needle = find.trim().toLowerCase();
  const mine = all.filter((x) => x.session && (!needle || x.title?.toLowerCase().includes(needle) || x.last?.toLowerCase().includes(needle)));
  // Those nothing was said in yet: the one open, and each one left with something in it.
  // Only once the list was read: before that, any of them may be a kept one the list has not named.
  const listed = sessions.data?.data?.sessions;
  const current = room ? "" : session;
  const held = heldHere(project);
  const none = own === false;
  const say = useRoomMay(project, "product_say").state;
  const may = { rename: useRoomAllowed(project, "product_session_rename"), delete: useRoomAllowed(project, "product_session_delete") };
  const stays = say === "allowed" ? NEW_CONVERSATION : THE_ROOM;
  const empty = say === "refused" ? "nothing was said in it" : "say something to start it";
  // The first one is listed by the server once something was said in it. Until then its row says what
  // was left in it, or what opening it does.
  const firstLeft = (room || Boolean(session)) && unsentIn(conversationKey(project, false, "")).length > 0;
  const unsaid = needle || !Array.isArray(listed) ? [] : (current && !held.includes(current) ? [current, ...held] : held).filter((id) => !listed.some((x) => x.session === id));
  return (
    <aside id="product-rail" className={s.rail} data-fit={fit} aria-labelledby="product-rail-title">
      <div className={s.railHead}>
        <div>
          <h2 id="product-rail-title">Conversations</h2>
          <span className={s.sub}>with {agent}</span>
        </div>
        <Button
          id="product-rail-hide"
          tier="quiet"
          icon={fit === "wide" ? "sidebar" : "close"}
          aria-label={fit === "wide" ? "Hide the conversations" : "Close the conversations"}
          aria-expanded="true"
          aria-controls="product-rail"
          onClick={onHide}
        />
      </div>
      <div className={s.railBody}>
        {say === "allowed" && (
          <Button icon="plus" size="sm" className={s.newConv} data-focus-key={NEW_CONVERSATION} disabled={none} aria-describedby={none ? "product-rail-none" : undefined} onClick={onNew}>
            New conversation
          </Button>
        )}
        {say === "allowed" && none && (
          <p id="product-rail-none" className={s.railNone}>
            This browser keeps no cookies from this page, so it has no conversation of its own. Let it keep them, then open “Your first conversation”.
          </p>
        )}
        {sessions.error && <Note tone="alarm">The conversations could not be read: {sessions.error.message || "the server gave no reason"}</Note>}
        <h3 className={s.railSec}>Shared with the project</h3>
        <button type="button" className={s.conv} data-focus-key={THE_ROOM} aria-current={room || undefined} onClick={() => onPick(true, "")}>
          <b># Project room</b>
          <span>{!room && unsentIn(conversationKey(project, true, "")).length ? WAITS_THERE : said?.text ? `${said.text}${said.ts ? ` · ${ago(said.ts, now)}` : ""}` : "everybody on the project"}</span>
        </button>
        <h3 className={s.railSec}>{own ? "Only you" : "Yours"}</h3>
        <input type="search" className={s.findBox} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search your conversations" aria-label="Search your conversations" />
        {first ? (
          <Session project={project} x={first} may={may} stays={stays} on={!room && !session} onOpen={() => onPick(false, "")} onGone={() => onGone("")} />
        ) : (
          <button type="button" className={s.conv} data-first="" aria-current={(!room && !session) || undefined} onClick={() => onPick(false, "")}>
            <b>Your first conversation</b>
            <span>{firstLeft ? (none ? HELD_THERE : WAITS_THERE) : none ? "opens the project room in this browser" : own ? "private — only you" : empty}</span>
          </button>
        )}
        {/* A conversation just started has said nothing yet, so the server does not list it: it is
            listed here, marked as the one open, and offers no rename or delete until it holds
            something (the core page does the same). Left with a draft or a message that waits, it
            stays, and says so: what was typed in it is nowhere else. */}
        {unsaid.map((id) => (
          <div key={id} className={s.convRow}>
            <button type="button" className={s.conv} aria-current={id === current || undefined} onClick={() => onPick(false, id)}>
              <b>New conversation</b>
              <span>{id === current ? (none ? "this browser cannot open it" : empty) : leftIn(project, id, none)}</span>
            </button>
          </div>
        ))}
        {needle && !mine.length && all.some((x) => x.session) && <p className={s.sub}>No conversation of yours matches.</p>}
        {mine.map((x) => (
            <Session key={x.session} project={project} x={x} may={may} stays={stays} on={!room && session === x.session} onOpen={() => onPick(false, x.session)} onGone={() => onGone(x.session)} />
        ))}
      </div>
      <p className={s.railNote}>{room ? "The project room: everybody on the project reads and writes here, and the role answers what names it." : reads === "own" ? "Only you can read this conversation." : reads === "project" ? "The project reads what is written here. What you write is held until you send it there." : "\u00a0"}</p>
    </aside>
  );
}

/** A message left in a conversation the person went away from: it is sent by that conversation's own
 *  connection, so it goes once the conversation is opened again, and its row says so. */
const WAITS_THERE = "A message waits to send: open it to send it";

/** One left where opening it sends nothing. */
const HELD_THERE = "A message is held: open it to send it or take it back";

/** What a conversation with nothing said in it was left with. It has no title and no last line, so its
 *  draft's own words tell it from another. They are cut as the server cuts a last line. */
function leftIn(project: string, session: string, none: boolean) {
  const key = conversationKey(project, false, session);
  const draft = draftIn(key);
  if (!unsentIn(key).length) return `Draft: ${draft.slice(0, 160)}`;
  if (none) return HELD_THERE;
  return draft ? "A message and a draft wait: open it to send them" : WAITS_THERE;
}

/** The rail's own button, by the key the focus finds it with, and the row that is there for everybody. */
const NEW_CONVERSATION = "conversation:new";
const THE_ROOM = "conversation:room";

function Session({ project, x, may, stays, on, onOpen, onGone }: { project: string; x: { session: string; title: string; last: string; last_ts: string }; /** Each offered to who the server says may (#335). */ may: { rename: boolean; delete: boolean }; /** Where the focus goes once this row is gone. */ stays: string; on: boolean; onOpen: () => void; onGone: () => void }) {
  const client = useQueryClient();
  const now = useNow();
  const [renaming, setRenaming] = useState(false);
  // A name being written when it stops being theirs to give is given up, as Escape gives it up.
  if (renaming && !may.rename) setRenaming(false);
  const question = useQuestion<"delete">(() => may.delete, `conversation:${x.session}:open`);
  // A conversation with no title is named as its row names it, in the row and when deleting it.
  const shown = x.title || (x.session ? "Untitled conversation" : "Your first conversation");
  const del = useMutation({
    mutationFn: () => act("product_session_delete", { project, session: x.session }),
    onSuccess: (out) => {
      toast.ok("Conversation deleted", out.message);
      // Its row goes with the next read of the list, so the focus goes to what stays.
      question.end(stays);
      onGone();
      void client.invalidateQueries({ queryKey: ["product-act", "product_sessions", project] });
    },
    onError: (e) => {
      question.refuse(e);
      sayNotDone(e, "Not deleted", "Deleting the conversation", "The list is read again: one that was deleted is no longer there.", true);
      if (noAnswer(e)) void client.invalidateQueries({ queryKey: ["product-act", "product_sessions", project] });
    },
  });
  const rename = useMutation({
    mutationFn: (title: string) => act("product_session_rename", { project, session: x.session, title }),
    onError: (e) => sayNotDone(e, "Not renamed", "Renaming the conversation", "The list is read again, and shows the name it has.", true),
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
          onBlur={(e) => {
            setRenaming(false);
            // A name left as it was is not saved as a chosen one; an empty one gives the title back.
            if (e.target.value.trim() !== x.title) rename.mutate(e.target.value.trim());
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              // Escape here gives the name up, and nothing else: the drawer around it stays open.
              e.preventDefault();
              setRenaming(false);
            }
          }}
        />
      ) : (
        <button type="button" className={s.conv} data-first={x.session ? undefined : ""} data-focus-key={`conversation:${x.session}:open`} aria-current={on || undefined} onClick={onOpen}>
          <b>{shown}</b>
          <span>{!on && unsentIn(conversationKey(project, false, x.session)).length ? WAITS_THERE : `${x.last} · ${ago(x.last_ts, now)}`}</span>
        </button>
      )}
      {question.asked ? (
        <div className={s.convAsk}>
          <AskInPlace question={`Delete “${shown}”?`} yes="Delete conversation" no="Keep it" ends may={question.may} refusal={question.refusal} busy={del.isPending} onYes={() => del.mutate()} onNo={() => question.end(`conversation:${x.session}:delete`)}>
            <p>What you said in it is erased. What it already became in the product, a requirement or a card, stays.</p>
          </AskInPlace>
        </div>
      ) : (may.rename || may.delete) && (
        <div className={s.convActs}>
          {may.rename && (
            <button type="button" aria-label="Rename" title="Rename" onClick={() => setRenaming(true)}>
              <Icon name="edit" size={13} />
            </button>
          )}
          {may.delete && (
            <button type="button" aria-label="Delete" title="Delete: what you said is erased; what it already became in the product stays" data-focus-key={`conversation:${x.session}:delete`} onClick={() => question.ask("delete")}>
              <Icon name="close" size={13} />
            </button>
          )}
        </div>
      )}
      <Refused error={rename.error} />
    </div>
  );
}

/** The conversation, as the room draws it and as the dock (#96) mounts it: the same component, so the
 *  dock is no second implementation. In the dock it is part of a dialog, not a region of the page. */
export function Conversation({
  draftKey,
  keyed,
  onReads,
  onRoom,
  project,
  agent,
  room,
  session,
  title,
  seed,
  seededRef,
  covered,
  inert,
  lead,
  tools,
  dock = false,
}: {
  draftKey: string;
  /** Whether the server said, with the list of conversations, that this browser has any of its own. */
  keyed?: boolean;
  /** Told who reads this conversation, as the server says it. */
  onReads?: (at: string, reads: Readers) => void;
  /** Opens the project's room. */
  onRoom: () => void;
  project: string;
  agent: string;
  room: boolean;
  session: string;
  title: string;
  seed: { text: string; n: number };
  seededRef: { current: number };
  /** A sheet is over it (a phone's panel): kept, with its draft, and out of sight. */
  covered: boolean;
  /** Something is open over it, and only that thing answers until it closes. */
  inert: boolean;
  lead: ReactNode;
  tools: ReactNode;
  /** Mounted in the dock's drawer, over another page: a div, with a second-level title. */
  dock?: boolean;
}) {
  const chat = useProductConversation(project, room, session);
  const composer = useRef<HTMLTextAreaElement>(null);
  const client = useQueryClient();
  // THE CONVERSATION ASKED FOR AS THE PERSON'S OWN IS NOT THEIRS: the server opened the project's room in
  // its place, or opened nothing and says that this browser has none of its own.
  const elsewhere = !room && chat.readers === "project";
  const none = elsewhere || (!room && Boolean(chat.refusal) && keyed === false);
  const reads: Readers = room || elsewhere ? "project" : none ? "" : chat.readers;
  useEffect(() => onReads?.(draftKey, reads), [onReads, draftKey, reads]);
  // The list says whether this browser has conversations of its own, and the page words the rail and New
  // conversation by it: one that opened otherwise than the list said has it read again.
  const doubted = !room && (chat.readers === "own" ? keyed === false : (elsewhere || Boolean(chat.refusal)) && keyed !== false);
  useEffect(() => {
    if (doubted) void client.invalidateQueries({ queryKey: ["product-act", "product_sessions", project] });
  }, [client, project, doubted]);
  const why = useId();
  // WHO MAY WRITE HERE IS THE SERVER'S TO SAY (#335), asked once and not at each message, so a person who may
  // is not stopped by a connection that dropped since: what they send waits (#315). Anybody else reads the
  // thread over a box that takes nothing: not a word, not a file. "" where it is not refused.
  const say = useRoomMay(project, "product_say");
  const maySay = say.state === "allowed";
  const mayNot = say.state === "refused" ? (say.why ?? "The server does not let you write here, and gave no reason.") : "";
  // A file is not held for an answer that is not coming: a box waits to be typed in, a file would say that it is
  // being sent. What failed, and the way to ask again, is the page's to say (`MayUnread`).
  const noFiles = mayNot || (say.state === "failed" ? "what you may do here could not be read" : "");
  const mayAnswer = useRoomAllowed(project, "product_answer", { card: chat.staged?.card });
  // A conversation just started is listed once something was said in it. The list is read as a message
  // is sent, which can be before the server has stored it, so it is read again as the lines change,
  // for as long as the open conversation is not in it (the entry "New conversation" gives way then).
  const lastLine = chat.turns.at(-1)?.id;
  useEffect(() => {
    if (room || !session || !lastLine) return;
    const key = ["product-act", "product_sessions", project];
    const read = client.getQueriesData<{ data?: { sessions?: SessionRow[] } }>({ queryKey: key });
    const listed = read.some(([, answer]) => answer?.data?.sessions?.some((x) => x.session === session));
    if (read.length && !listed) void client.invalidateQueries({ queryKey: key });
  }, [client, project, room, session, lastLine]);
  // A report asked for from the Cards view is said here, once, and stays with the thread.
  const report = useReports((st) => st.last);
  const reported = useRef(useReports.getState().last?.n ?? 0);
  useEffect(() => {
    if (!report || report.n <= reported.current) return;
    reported.current = report.n;
    if (report.project === project) chat.note(report.text || "Done.", { label: report.label });
  }, [report, project, chat]);
  // EACH REPLY OF THE ROLE reads again what it may have changed: what waits on the person, the
  // cards, and the list of conversations. The history read as the conversation opens is not one.
  const lastReply = useRef<string | null>(null);
  const newest = [...chat.turns].reverse().find((t) => t.who === "agent" && !t.local)?.id ?? "";
  useEffect(() => {
    if (!chat.ready) return;
    if (lastReply.current === null) {
      lastReply.current = newest;
      return;
    }
    if (newest === lastReply.current) return;
    lastReply.current = newest;
    for (const name of ["product_agenda", "product_board", "product_sessions"]) void client.invalidateQueries({ queryKey: ["product-act", name, project] });
  }, [chat.ready, newest, client, project]);
  // WHAT WAITS HERE CAN CHANGE WITH NO REPLY to say so (answered in another tab, or too old): For you
  // lists it too, and is read again, unless a read asked for by what changed it is on its way.
  const waitsHere = chat.staged?.token ?? "";
  const lastWait = useRef<string | null>(null);
  useEffect(() => {
    if (!chat.ready) return;
    const was = lastWait.current;
    lastWait.current = waitsHere;
    if (was !== null && was !== waitsHere) void client.invalidateQueries({ queryKey: ["product-act", "product_agenda", project] }, { cancelRefetch: false });
  }, [chat.ready, waitsHere, client, project]);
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
    addTo(box, draftKey, seed.text);
  }, [seed, seededRef, draftKey]);
  // A FILE GOES UP ON THE SAME WORD A MESSAGE GOES ON: the server's, for this conversation, on the connection
  // that is up. Not on the list's (`keyed`), nor on what was said before the connection dropped: a browser can
  // have stopped keeping cookies since either, and a file that went to the project's room is not taken back.
  const theirs = chat.readers === "own" && chat.presence.state !== "connecting";
  // And only for who may write here: the server takes a file as part of what is said (`product_say`).
  const attachments = useAttachments(project, room, session, { open: maySay && (room || theirs), shut: noFiles || (none ? ONLY_THE_ROOM : "") });
  const [dropping, setDropping] = useState(false);
  const [hint, setHint] = useState("");
  // A phone's panel over the conversation, or the conversations' drawer, hides that the microphone is on.
  const dictation = useDictation(composer, { offered: maySay, away: covered || inert });
  const thread = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const now = useNow();
  // The answers given to what this conversation asked, here or in For you (`answers.ts`).
  const here = conversationKey(project, room, session);
  const give = useAnswer(project);
  const given = useAnswers((st) => st.given);
  const answers = Object.values(given).filter((g) => g.where === here);
  // AN ANSWER THAT CAME IS A LINE OF THIS CONVERSATION, drawn once: the server sends no frame for it, so
  // this is the only way a person sees what their click came to before a reconnect. One that came before
  // the conversation was opened is drawn on the reply that asked, or left to the history. Before the
  // page is painted, so the buttons it answered are not seen again in between.
  const drawn = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    if (!chat.ready) return;
    const opening = !drawn.current;
    const had = (drawn.current ??= new Set());
    for (const g of answers) {
      if (!g.came || had.has(g.id)) continue;
      had.add(g.id);
      const asked = askedOn(chat.turns, g.staged);
      const on = g.on ?? (asked && refOf(asked));
      if (opening && !(on && lineOf(chat.turns, on))) continue;
      // Answered, so it waits no more; what the server has said waits since then is another one, and
      // stays. After a refusal, what still waits is the server's to say.
      if (!opening && settled(g)) chat.setStaged((now) => (now?.token === g.staged.token ? null : now));
      chat.note(g.came.text, { answers: g.id, token: g.staged.token, pressed: buttonOf(g), ...(on ? { on } : {}), outcome: g.came.outcome, ...(opening ? { ts: g.came.ts } : {}) });
    }
  }, [answers, chat]);

  // THE ASK IS DRAWN ON THE REPLY THAT ASKED (#315): what waits, the answer on its way, and then what
  // it came to. An outcome that stands on its reply is the click and its recorded answer, so the lines
  // the history holds for the two are not drawn again under it.
  const onReply = new Map<string, Turn>();
  const told = new Set<string>();
  for (const note of chat.turns) {
    const line = note.outcome && note.on && lineOf(chat.turns, note.on);
    if (!line) continue;
    onReply.set(line.id, note);
    told.add(note.id);
    if (note.answers) told.add(note.answers);
  }
  const lines = chat.turns.filter((t) => !told.has(t.id) && !(t.inReplyTo && told.has(t.inReplyTo)));
  const click = answers.findLast((g) => !g.came);
  const asking = click?.staged ?? chat.staged;
  const askingLine = click?.on ? lineOf(lines, click.on) : asking ? askedOn(lines, asking) : undefined;
  const press = (yes: boolean) => {
    if (!chat.staged) return;
    give({ yes, staged: chat.staged, where: here, on: askingLine && refOf(askingLine) });
    // On no reply, the strip goes with the answer: the focus stays in the conversation it was in.
    if (!askingLine) thread.current?.focus({ preventScroll: true });
  };
  const askOf = (line: Turn | undefined, note = line && onReply.get(line.id)): Ask | undefined => {
    const here = line && asking && askingLine === line;
    if (!here && !note) return undefined;
    return {
      ...(here && (click ? { sending: buttonOf(click) } : { staged: asking, about: line?.typed || asking.proposal?.title })),
      // A newer proposal on the same reply is a question of its own, not what came of the last one.
      ...(note && (!here || note.token === asking.token) ? { said: { outcome: note.outcome!, text: note.text, pressed: note.pressed ?? "", when: ago(note.ts, now) } } : {}),
    };
  };

  // WHERE THE ASK IS, WHEN IT IS NOT ON SCREEN: the pill that leads back to it points there.
  const [askEl, setAskEl] = useState<HTMLElement | null>(null);
  const [askOut, setAskOut] = useState<"" | "above" | "below">("");
  useEffect(() => {
    if (!askEl || typeof IntersectionObserver !== "function") return;
    const seen = new IntersectionObserver(
      (entries) => {
        const e = entries.at(-1)!;
        setAskOut(e.isIntersecting ? "" : e.boundingClientRect.top < (e.rootBounds?.top ?? 0) ? "above" : "below");
      },
      { root: thread.current, threshold: 0.5 },
    );
    seen.observe(askEl);
    return () => {
      seen.disconnect();
      setAskOut("");
    };
  }, [askEl]);

  // To who may not answer, a proposal is there to be read, and no pill leads back to it.
  const answering = mayAnswer ? { onAnswer: press, onWaiting: setAskEl } : {};

  // Which long answers are open. By what each answers, where it says: a reply that landed gets another
  // id when the conversation is read again, and stays as the person left it.
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  // THE THREAD FOLLOWS ONLY A READER WHO IS AT ITS END. Where the reader stood is noted as they
  // scroll; a new message moves the view only from the end, and earlier messages put before the
  // first one keep the message being read where it was, by the height they added.
  // Only the reader's own scrolling clears `atEnd`: a scroll event while the page's own smooth
  // scroll is still running (`own`, until it gets there or ends) is not the reader leaving.
  const atEnd = useRef(true);
  const own = useRef(false);
  // Where the thread last stood. The page's own scroll only goes down, so one that went up is the reader's,
  // whatever `own` says: words can come between their hand and the scroll it makes.
  const stood = useRef(0);
  const seen = useRef({ first: "", newest: "", height: 0 });
  const newestLine = chat.turns.at(-1)?.id ?? "";
  const written = chat.writing?.text;
  // Since when the reader has been away from the end: the newest line as they left it, or null at the
  // end. What came after it, or is being written, is what the pill brings them back to.
  const [away, setAway] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = thread.current;
    if (!el) return;
    const first = chat.turns[0]?.id ?? "";
    const newest = chat.turns.at(-1)?.id ?? "";
    const before = seen.current;
    const prepended = before.first !== "" && first !== before.first && chat.turns.some((t) => t.id === before.first);
    if (prepended) el.scrollTop += el.scrollHeight - before.height;
    else if (atEnd.current) {
      own.current = true;
      // Words come several times a second: a smooth scroll would be started again by each, and lag.
      el.scrollTo({ top: el.scrollHeight, behavior: written && newest === before.newest ? "instant" : "smooth" });
    }
    seen.current = { first, newest, height: el.scrollHeight };
    stood.current = el.scrollTop;
    // What waits is told after the reply that asks it: the ask takes room under it, and is followed too.
  }, [chat.turns, chat.presence.state, written, chat.staged]);
  // An answer opened or closed changes where the end is, with no scroll of the reader's to say so.
  const moved = (by: number) => {
    const el = thread.current;
    if (!el) return;
    own.current = false;
    if (by) el.scrollTop += by;
    seen.current.height = el.scrollHeight;
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    atEnd.current = end;
    setAway((was) => (end ? null : (was ?? newestLine)));
  };
  const toNewest = () => {
    const el = thread.current;
    if (!el) return;
    atEnd.current = true;
    own.current = true;
    setAway(null);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    // The pill goes as it is pressed: the focus stays with what it brought the person to.
    el.focus({ preventScroll: true });
  };
  const toAsk = () => {
    // The page's own scroll to the newest line, if one is running, ends here: this is the person's.
    own.current = false;
    askEl?.scrollIntoView({ block: "center", behavior: "smooth" });
    // On the strip and not on a button of it: Enter pressed again must not be a yes.
    askEl?.focus({ preventScroll: true });
  };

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
    if (!maySay) return;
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
    const said = room ? forRoom(text) : text;
    // Never refused for the connection: without one it waits in the thread, and goes when it is back.
    dictation.end();
    chat.say(said, carried, pageContext(addressNow(), project));
    if (box) {
      box.value = "";
      box.style.height = "";
    }
    drafts.delete(draftKey);
    attachments.clear();
    setHint("");
    void client.invalidateQueries({ queryKey: ["product-act", "product_sessions", project] });
    // What this message carried is among the conversation's files now.
    void client.invalidateQueries({ queryKey: filesKey(project, room, session) });
  };

  // WHAT BECOMES OF A MESSAGE HELD HERE IS THE PERSON'S TO SAY: it was written for them and the role alone.
  // Sent to the room, it is the room's message, on the room's own connection, and the room is what opens.
  const toRoom = (t: Turn) => {
    moveUnsent(t.id, conversationKey(project, room, session), conversationKey(project, true, ""), forRoom(t.text));
    onRoom();
  };
  const takeBack = (t: Turn) => {
    chat.withdraw(t.id);
    if (t.attachments?.length) attachments.giveBack(t.attachments);
    if (composer.current) addTo(composer.current, draftKey, t.text);
  };

  const link = useLive((st) => st.product);
  const productEnded = useLive((st) => st.productEnded);

  // Inside the shell's main, so a region of it and not a second one.
  const Root = dock ? "div" : "section";
  return (
    <Root
      className={s.chat}
      aria-label={dock ? undefined : "Conversation"}
      data-dropping={dropping || undefined}
      data-covered={covered || undefined}
      inert={inert}
      onDragOver={(e) => {
        // Only files are dropped here; the box shows it will take them while they are held over it.
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setDropping(!noFiles);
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
        {lead}
        {/* The head names the conversation open (#102), and says who reads it. */}
        <div className={s.titleBox}>
          {dock ? <h2>{elsewhere ? "Project room" : title}</h2> : <h1>{elsewhere ? "Project room" : title}</h1>}
          {reads && <span className={s.scope}>{reads === "own" ? "Private" : "Shared"}</span>}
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
        </div>
        {tools}
      </header>
      {(link === "reconnecting" || link === "offline" || link === "ended") && (
        <div className={s.linkRow} role="group" aria-label="The connection">
          <b>
            <Icon name="alert" size={14} />
            {link === "ended" ? sentence(endedWord(productEnded)) : link === "offline" ? "Offline" : "Reconnecting"}
          </b>
          {!mayNot && <span>{none ? "What you write is held here. Keep this page open to keep it." : "What you send waits here and goes when the conversation is back. Keep this page open until then."}</span>}
          {/* While it is trying by itself there is nothing to press. */}
          {link !== "reconnecting" && (
            <Button
              size="sm"
              icon="refresh"
              onClick={() => {
                chat.reconnect();
                // The button goes as it is pressed: what the person came to do is write.
                composer.current?.focus();
              }}
            >
              Reconnect now
            </Button>
          )}
        </div>
      )}
      {none && (
        <div className={s.linkRow} data-why="" role="group" aria-label="Who reads this conversation">
          <b id={`${why}-what`} role="status">
            <Icon name="alert" size={14} />
            {elsewhere ? "The project reads what is written here" : "This browser has no conversation of its own"}
          </b>
          <span id={`${why}-why`}>
            {elsewhere
              ? "This browser keeps no cookies from this page, so the server cannot tell you from anybody else, and opened the project room. What you write is held until you send it there. For a conversation of your own, let the browser keep cookies for this page and try again."
              : "It keeps no cookies from this page, so the server cannot tell you from anybody else. What you write is held here. Let the browser keep cookies for this page and try again, or write in the project room."}
          </span>
          <Button
            size="sm"
            icon="refresh"
            onClick={() => {
              chat.reconnect(true);
              // The row goes while it is asked again: what the person came to do is write.
              composer.current?.focus();
            }}
          >
            Try again
          </Button>
        </div>
      )}
      <div className={s.threadBox}>
      {/* A log: a line that lands is said once, whole, and what is being written is said by nobody
          until it lands (BeingWritten). A keyboard reaches it to scroll it (WCAG 2.1.1). */}
      <div
        className={s.thread}
        ref={thread}
        role="log"
        aria-label={`Conversation with ${agent}`}
        aria-live="polite"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          const left = el.scrollHeight - el.scrollTop - el.clientHeight;
          const up = el.scrollTop < stood.current;
          stood.current = el.scrollTop;
          if (own.current && !up) {
            if (left < 1) own.current = false;
            return;
          }
          own.current = false;
          atEnd.current = left < 40;
          setAway((was) => (left < 40 ? null : (was ?? newestLine)));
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
        ) : !lines.length ? (
          <Empty agent={agent} room={room || elsewhere} onPick={maySay ? (t) => { if (composer.current) { composer.current.value = t; drafts.set(draftKey, t); composer.current.focus(); } } : undefined} />
        ) : (
          lines.map((t) => {
            const ask = t.outcome ? undefined : askOf(t);
            const strip = ask && <AskStrip ask={ask} notch {...answering} />;
            if (t.who !== "agent") return <Bubble key={t.id} t={t} agent={agent} now={now} at={{ project, room, session }} held={none && t.waits ? { toRoom: t.attachments?.length || !maySay ? undefined : () => toRoom(t), takeBack: () => takeBack(t) } : undefined} />;
            const said = t.inReplyTo || t.id;
            return (
              <Fragment key={t.id}>
                {t.outcome ? (
                  // What was answered on no reply that could be told stands where it was answered.
                  <div className={s.loose} data-who="agent">
                    <AskStrip ask={askOf(undefined, t)!} notch={false} />
                  </div>
                ) : (
                  <Bubble t={t} agent={agent} now={now} at={{ project, room, session }} open={opened[said] ?? Boolean(t.watched)} onOpen={(open) => setOpened((was) => ({ ...was, [said]: open }))} onMoved={moved} strip={strip} />
                )}
              </Fragment>
            );
          })
        )}
        {/* Somebody else's answer, or the one before a queued message, is read as it is written; that
            the role is at work on another's is said only by the place in the queue, in the head. */}
        {(written || (atWork(chat.presence) && !(chat.presence.ahead > 0))) && <BeingWritten agent={agent} presence={chat.presence} text={written ?? ""} />}
        {/* Which reply asked cannot always be told (`askedOn`): then the ask is under what was said last. */}
        {asking && !askingLine && (
          <div className={s.loose}>
            <AskStrip ask={click ? { sending: buttonOf(click) } : { staged: asking, about: asking.proposal?.title }} notch={false} {...answering} />
          </div>
        )}
      </div>
      {askOut && (
        <button type="button" className={`${s.toNewest} ${s.toAsk}`} onClick={toAsk}>
          <Dot tone="alarm" />
          {agent} waits for your answer
          <Icon name={askOut === "above" ? "arrowUp" : "arrowDown"} size={14} />
        </button>
      )}
      {away !== null && (written || newestLine !== away) && (
        <button type="button" className={s.toNewest} onClick={toNewest}>
          <Icon name="arrowDown" size={14} />
          {written ? `${agent} is still answering · Jump to the newest` : "Jump to the newest"}
        </button>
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
          // For whoever may not write it stays in its place and in the tab order, with what was typed in it, and
          // says why: the thread over it is theirs to read, and nothing else would say that writing is not.
          readOnly={!maySay}
          aria-disabled={!maySay || undefined}
          aria-busy={say.state === "unknown" || undefined}
          aria-describedby={[none && `${why}-what ${why}-why`, mayNot && `${why}-not`].filter(Boolean).join(" ") || undefined}
          placeholder={none ? "What you write here is held, not sent" : room ? `Message the room — ${agent} answers what names it` : `Ask ${agent} anything about the product`}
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
          {maySay && (
            <>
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
              <Dictate dictation={dictation} />
              <DictationSaid
                dictation={dictation}
                over={attachments.files.some((f) => f.status === "sending") ? hint : ""}
                rest="Enter sends · Shift+Enter for a new line · drop files here"
                className={s.hint}
              />
            </>
          )}
          {mayNot && (
            <p id={`${why}-not`} className={s.notSaid}>
              {mayNot}
            </p>
          )}
          <button type="submit" className={s.send} aria-label="Send" disabled={!maySay} aria-busy={say.state === "unknown" || undefined}>
            <Icon name="send" size={15} />
          </button>
        </div>
      </form>
    </Root>
  );
}

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

const atWork = (presence: Presence) => presence.state === "thinking" || presence.state === "answering";

/** THE ANSWER BEING WRITTEN (#317): what the role is doing, then its words as they come. It is no line
 *  of the conversation, and a screen reader is not told of it word by word: it is busy and says nothing
 *  of its own, the head's status line says what the role is doing, and the answer is said when it lands
 *  in its place. A connection that drops leaves what was read, with no caret: nothing moves there. */
function BeingWritten({ agent, presence, text }: { agent: string; presence: Presence; text: string }) {
  const moving = atWork(presence);
  return (
    <div className={s.bubble} data-who="writing" role="group" aria-label={moving ? `${agent} is answering` : `What ${agent} had written so far`} aria-busy="true" aria-live="off">
      <span className={s.speaker}>
        {agent}
        {text ? (moving ? " · answering…" : " · not finished") : ""}
      </span>
      {text ? (
        <div className={s.said}>
          <Markdown breaks caret={moving}>{withoutSignOff(text, agent)}</Markdown>
        </div>
      ) : (
        <p className={s.stage}>
          {agent} is {presence.stage ?? presence.state}
          <span className={s.typing} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </p>
      )}
    </div>
  );
}

interface BubbleProps {
  t: Turn;
  agent: string;
  now: number;
  at: Where;
  /** Whether a long answer is shown whole, and what is told when that changes. */
  open?: boolean;
  onOpen?: (open: boolean) => void;
  onMoved?: (by: number) => void;
  /** What this reply asked the person, printed on it. */
  strip?: ReactNode;
  /** A message this conversation will not send, and what the person can make of it. One with files has
   *  no `toRoom`: the server keeps a file for the conversation it was attached in, and refuses it in another.
   *  Nor has one of somebody who may not write in the room. */
  held?: { toRoom?: () => void; takeBack: () => void };
}

function Bubble({ t, agent, now, at, open = false, onOpen = () => {}, onMoved = () => {}, strip, held }: BubbleProps) {
  return (
    <div className={s.bubble} data-who={t.mine ? "me" : t.who} data-sending={(t.sending && !t.waits) || undefined}>
      {!t.mine && (
        <span className={s.speaker}>
          {t.who === "agent" ? agent : t.speaker || "someone"}
          {t.label ? ` · ${t.label}` : ""}
        </span>
      )}
      {t.who === "agent" ? <Answer text={withoutSignOff(t.text, agent)} open={open} onOpen={onOpen} onMoved={onMoved} /> : t.text && !isFilesPlaceholder(t.text, t.attachments) ? <p>{t.text}</p> : null}
      {!!t.attachments?.length && <SentFiles files={t.attachments} at={at} />}
      {strip}
      {t.waits ? (
        <span className={s.when} data-waits="">
          <Icon name="clock" size={12} />
          {held ? `Not sent: ${ONLY_THE_ROOM}${t.attachments?.length ? ", and its files were attached for you alone" : ""}` : "Waits to send: it goes when the conversation is back"}
        </span>
      ) : (
        <span className={s.when}>{t.refused ? `Not delivered — ${t.refused}` : t.sending ? "sending…" : t.receipt ? `${ago(t.ts, now)} · ${t.receipt}` : ago(t.ts, now)}</span>
      )}
      {held && (
        <div className={s.confirmRow}>
          {held.toRoom && (
            <Button size="sm" onClick={held.toRoom}>
              Send it to the project room
            </Button>
          )}
          <Button size="sm" tier="quiet" onClick={held.takeBack}>
            Take it back
          </Button>
        </div>
      )}
    </div>
  );
}

function Empty({ agent, room, onPick }: { agent: string; room: boolean; /** None for somebody who may not write here. */ onPick?: (t: string) => void }) {
  const ideas = ["What is being built right now?", "What is waiting on me?", "What did we ship last week?"];
  return (
    <div className={s.empty}>
      <p>
        {room ? "Nobody has said anything in the room yet." : !onPick ? "Nothing was said here yet." : `Ask ${agent} about the product in your own words — what is being built, what shipped, what you need next.`}
      </p>
      {onPick && (
        <div className={s.ideas}>
          {ideas.map((i) => (
            <button key={i} type="button" onClick={() => onPick(i)}>
              {i}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** What the last breakdown left out, on the row it is retried from: how many fronts, and each one's
 *  title and cause a click away. Nothing is drawn when none was left out. The count is the
 *  server's `not_filed`, the fronts its `left_out`; both come from the read as they are. */
function LeftOut({ r, retry }: { r: Requirement; retry: boolean }) {
  const out = r.filed?.left_out ?? [];
  const count = Math.max(Number(r.filed?.not_filed) || 0, out.length);
  if (!count) return null;
  return (
    <div className={s.warn}>
      <p>
        {count} not filed by the last breakdown
        {retry ? " — Break down… files what is missing" : ""}
      </p>
      {!!out.length && (
        <details>
          <summary>why</summary>
          <ul>
            {out.map((f, i) => (
              <li key={i}>
                {f.front ? <b>{f.front} — </b> : null}
                {f.why || "no short reason was recorded"}
                {f.found && f.found !== f.why ? ` · ${f.found}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** What the yes does, told before it is given. Which it is comes from the server's row: a requirement
 *  read off the code describes what is already built, so accepting it files nothing; any other has
 *  its work filed. Never re-derived here from the status. */
const acceptingWords = (r: Requirement) =>
  r.came_from_the_code
    ? "It describes what the code already does, so this confirms existing behaviour: no work is filed. After this the factory argues from it and treats a change in that behaviour as a defect."
    : "After this the factory argues from it, and work is filed onto the board.";

/** What the server found wrong or contradictory in the requirements as a whole, as it said it. */
function Findings({ list }: { list: { level?: string; message?: string; path?: string }[] }) {
  if (!list.length) return null;
  return (
    <ul className={s.findings} aria-label="Findings">
      {list.map((f, i) => (
        <li key={i}>
          <b>{f.level || "finding"}</b>: {f.message}
          {f.path ? ` · ${f.path}` : ""}
        </li>
      ))}
    </ul>
  );
}

/** Where the cards that execute a requirement are, each in the server's words for its column's stage; a
 *  board that could not be read is said, never drawn as no card. The fronts left out are `LeftOut`'s. */
function FiledCards({ r }: { r: Requirement }) {
  const words = useWords();
  const cards = r.filed?.cards;
  if (cards === undefined) return null;
  if (cards === null) return <p className={s.sub}>The board could not be read, so where its cards are is not known.</p>;
  if (!cards.length) return null;
  const where = (c: (typeof cards)[number]) => (c.closed ? `${c.ref} closed` : `${c.ref} (${words.stages.get(c.stage) ?? c.stage})`);
  return (
    <p className={s.sub}>
      {cards.length} card{cards.length === 1 ? "" : "s"}: {cards.map(where).join("; ")}
    </p>
  );
}

/** What each status means and allows, from the same words the row's buttons are drawn from, so the
 *  two cannot disagree. */
function Legend() {
  const words = useWords();
  return (
    <dl className={s.legend} aria-label="What each status means and allows">
      {[...words.requirementStatuses].map(([status, w]) => (
        <div key={status}>
          <dt>{status}</dt>
          <dd>
            {w.meaning}. Allows: {w.allows}.
          </dd>
        </div>
      ))}
    </dl>
  );
}

type RequirementAct = "product_accept" | "product_break_down" | "product_drop";

/** One requirement: what it is, where its cards are, and what its status allows and this person may do, each
 *  asked in place. */
function RequirementRow({ project, r, titles, may, onAsk }: { project: string; r: Requirement; titles: Map<number, string>; may: Record<RequirementAct, boolean>; onAsk?: (n: number, title: string) => void }) {
  const client = useQueryClient();
  const words = useWords();
  const key = (name: string) => `requirement:${project}:${r.number}:${name}`;
  const can = (name: RequirementAct) => may[name] && (words.requirementStatuses.get(r.status)?.acts.includes(name) ?? false);
  const question = useQuestion<RequirementAct>(can, key("row"));
  const write = useMutation({
    mutationFn: (v: { name: RequirementAct; reason?: string; replaced?: string }) =>
      act(v.name, { project, number: String(r.number), yes: true, ...(v.reason ? { reason: v.reason } : {}), ...(v.replaced ? { replaced: v.replaced } : {}) }),
    onSuccess: (out) => {
      toast.ok("Done", out.message);
      // What was asked may not be allowed any more: "Ask" is on every row, whatever its status, for who may
      // write in the conversation.
      question.end(key(onAsk ? "ask" : "row"));
      void client.invalidateQueries({ queryKey: ["product-act"] });
    },
    // The question stays open, with what was typed in it: the server's sentence may ask for more.
    onError: (e) => {
      question.refuse(e);
      sayNotDone(e, "Not done", `Requirement ${r.number}`, "The requirements are read again: see its status there before you do it again.", true);
      if (noAnswer(e)) void client.invalidateQueries({ queryKey: ["product-act"] });
    },
  });
  const asked = question.asked;
  const asking = { busy: write.isPending, may: question.may, refusal: question.refusal, onNo: () => question.end(key(asked)) };
  return (
    <li id={`requirement-${r.number}`} tabIndex={-1} data-focus-key={key("row")} className={s.req} data-status={r.status}>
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
      <FiledCards r={r} />
      <LeftOut r={r} retry={can("product_break_down")} />
      {asked === "product_break_down" ? (
        <AskInPlace {...asking} question={`Break requirement ${r.number} down into work?`} yes="File the cards" onYes={() => write.mutate({ name: asked })}>
          <p>An agent reads it and files its cards into Backlog. Work already on the board is not filed twice, and starting any of it is still a person&apos;s decision.</p>
        </AskInPlace>
      ) : asked === "product_accept" ? (
        <AskInPlace {...asking} question={`Accept requirement ${r.number}?`} yes={`Accept requirement ${r.number}`} onYes={() => write.mutate({ name: asked })}>
          <p>{acceptingWords(r)}</p>
        </AskInPlace>
      ) : asked === "product_drop" ? (
        <DropRequirement {...asking} r={r} titles={titles} onDrop={(answer) => write.mutate({ name: asked, ...answer })} />
      ) : (
        <div className={s.reqActs}>
          {onAsk && (
            <Button size="sm" tier="quiet" data-focus-key={key("ask")} onClick={() => onAsk(r.number, r.title)}>
              Ask
            </Button>
          )}
          {can("product_break_down") && (
            <Button size="sm" data-focus-key={key("product_break_down")} onClick={() => question.ask("product_break_down")}>
              Break down…
            </Button>
          )}
          {can("product_accept") && (
            <Button size="sm" tier="primary" data-focus-key={key("product_accept")} onClick={() => question.ask("product_accept")}>
              Accept
            </Button>
          )}
          {can("product_drop") && (
            <Button size="sm" tier="quiet" data-focus-key={key("product_drop")} onClick={() => question.ask("product_drop")}>
              Drop
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** Why a requirement is dropped and, for one that had replaced others, what becomes of those. The
 *  server refuses such a drop until it is told which (#507), so nothing is chosen for the person and
 *  the yes waits for both. */
function DropRequirement({ r, titles, onDrop, ...asking }: { r: Requirement; titles: Map<number, string>; busy: boolean; may: boolean; refusal: unknown; onDrop: (answer: { reason: string; replaced?: string }) => void; onNo: () => void }) {
  const [reason, setReason] = useState("");
  const [replaced, setReplaced] = useState("");
  const id = useId();
  const behind = r.replaced_numbers ?? [];
  const one = behind.length === 1;
  const named = behind.map((n) => (titles.has(n) ? `${n} (${titles.get(n)})` : String(n))).join(", ");
  const choices = [
    { value: "restore", label: one ? `Put requirement ${behind[0]} back in force` : "Put them back in force" },
    { value: "none", label: `Leave ${one ? "it" : "them"} with no requirement, on purpose` },
  ];
  return (
    <AskInPlace
      question={`Drop requirement ${r.number}?`}
      yes={`Drop requirement ${r.number}`}
      ends
      {...asking}
      ready={Boolean(reason.trim()) && (!behind.length || Boolean(replaced))}
      onYes={() => onDrop({ reason: reason.trim(), ...(behind.length ? { replaced } : {}) })}
    >
      <p>It stays on record as dropped, with your reason.</p>
      <label className={s.askField}>
        <span>Why is it dropped?</span>
        <input className={s.cardInput} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {!!behind.length && (
        <fieldset className={s.askField}>
          <legend>
            It had replaced requirement{one ? "" : "s"} {named}. What becomes of {one ? "that one" : "those"}?
          </legend>
          {choices.map((c) => (
            <label key={c.value} className={s.askChoice}>
              <input type="radio" name={id} value={c.value} checked={replaced === c.value} onChange={() => setReplaced(c.value)} />
              {c.label}
            </label>
          ))}
        </fieldset>
      )}
    </AskInPlace>
  );
}

function Requirements({ project, at, onAsk }: { project: string; /** The one a For you item opened, 0 for none. */ at: number; /** None for somebody who may not write in the conversation. */ onAsk?: (n: number, title: string) => void }) {
  // Asked once here for every row of the list (#335).
  const may = {
    product_break_down: useRoomAllowed(project, "product_break_down"),
    product_accept: useRoomAllowed(project, "product_accept"),
    product_drop: useRoomAllowed(project, "product_drop"),
  };
  const read = useAct<{ requirements?: Requirement[]; findings?: { level?: string; message?: string; path?: string }[] }>("product_requirements", project);
  // Opened on one requirement: the focus goes to its row, where it is accepted or dropped, or to the
  // view's title while the list is read, or where it holds that one no more.
  useEffect(() => {
    const title = document.getElementById("product-panel-title");
    if (at && (focusLost() || document.activeElement === title)) (document.getElementById(`requirement-${at}`) ?? title)?.focus();
  }, [at, read.isPending]);
  if (read.isPending) return <Skeleton w="100%" h={120} />;
  const reqs = read.data?.data?.requirements;
  if (!reqs) return <Note tone="alarm">{read.data?.message || (read.error as Error | null)?.message || "The requirements could not be read."}</Note>;
  const findings = read.data?.data?.findings ?? [];
  if (!reqs.length)
    return (
      <>
        <Note>Nothing is written down yet.{onAsk ? " Say what you need in the conversation and it is drafted for you to confirm." : ""}</Note>
        <Findings list={findings} />
      </>
    );
  const titles = new Map(reqs.map((r) => [r.number, r.title]));
  return (
    <>
      <ol className={s.reqs}>
        {reqs.map((r) => (
          <RequirementRow key={r.number} project={project} r={r} titles={titles} may={may} onAsk={onAsk} />
        ))}
      </ol>
      <Legend />
      <Findings list={findings} />
    </>
  );
}

function Agenda({ project, agent, seen, onCard, onTalk, onRequirement }: { project: string; agent: string; seen: MutableRefObject<Set<string>>; onCard: (ref: string) => void; onTalk: (at: string, session: string) => void; onRequirement: (number: number) => void }) {
  // The first opening takes the room's count read as its own; each one after it reads again (#371).
  const first = !seen.current.has(project);
  useEffect(() => () => void seen.current.add(project), [seen, project]);
  const read = useAct<{ items?: AgendaItem[]; about?: string; empty?: string; unread?: string }>("product_agenda", project, {}, (q) => !first || Date.now() - q.state.dataUpdatedAt > ROOM_READ_SHARED_MS);
  if (read.isPending) return <Skeleton w="100%" h={80} />;
  const d = read.data?.data;
  if (!d?.items) return <Note tone="alarm">{read.error?.message || read.data?.message || "What is owed could not be read just now."}</Note>;
  // THE PARKED CARDS THAT COULD NOT BE READ ARE SAID, never "nothing is waiting" (core #482,
  // ADR-0041): the server says it (`unread`) beside what it could list, and what it lists stays.
  const unread = typeof d.unread === "string" ? d.unread : "";
  return (
    <>
      {d.about && <p className={s.about}>{d.about}</p>}
      {unread && (
        <div data-unread>
          <Note tone="alarm">{unread}</Note>
        </div>
      )}
      {!d.items.length && !unread && <Note>{d.empty || "Nothing is waiting on you here."}</Note>}
      {/* Three things, as the server tells them apart (`kind`): the proposals, what the role waits for,
          and the requirements to settle. */}
      <WaitingProposals project={project} items={d.items.filter((i) => i.kind === "proposal")} readAt={read.dataUpdatedAt} onTalk={onTalk} />
      <Waits title={`${agent} is waiting for`} items={d.items.filter((i) => i.kind !== "proposal" && !settles(i))} onCard={onCard} onTalk={onTalk} onRequirement={onRequirement} />
      <Waits title="Requirements to settle" items={d.items.filter(settles)} onCard={onCard} onTalk={onTalk} onRequirement={onRequirement} />
    </>
  );
}

const settles = (i: AgendaItem) => i.kind === "requirement" && Boolean(i.number);

/** What waits for the person, each opening where it is answered. */
function Waits({ title, items, onCard, onTalk, onRequirement }: { title: string; items: AgendaItem[]; onCard: (ref: string) => void; onTalk: (at: string, session: string) => void; onRequirement: (number: number) => void }) {
  const id = useId();
  if (!items.length) return null;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className={s.h3}>
        {title}
      </h3>
      <ol className={s.reqs}>
        {items.map((i, n) => (
          <li key={n} className={s.req}>
            <b>{i.what || i.said}</b>
            <p className={s.sub}>
              {i.said} · {i.when || i.since}
            </p>
            <span className={s.reqState} data-status={i.direction === "owed" ? "accepted" : "proposed"}>
              {i.chip || i.direction}
            </span>
            {settles(i) ? (
              <Button tier="quiet" size="sm" onClick={() => onRequirement(i.number!)}>
                Open requirement {i.number}
              </Button>
            ) : i.opens === "card" && i.card ? (
              <Button tier="quiet" size="sm" onClick={() => onCard(String(i.card))}>
                #{i.card}
              </Button>
            ) : (
              <Button tier="quiet" size="sm" aria-label={i.card ? `Open the conversation card ${i.card} was asked in` : "Open the conversation it was asked in"} onClick={() => onTalk(i.at ?? "", i.session ?? "")}>
                {i.card ? `#${i.card} · ` : ""}↩
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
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

function Cards({ project, card, walk = "", onLeave = () => {}, onSaid = () => {} }: { project: string; card?: string; walk?: string; onLeave?: () => void; onSaid?: () => void }) {
  const read = useAct<{ cards?: { ref: string; title: string; column: string; started?: boolean; opened_by_product?: string }[] | null }>("product_board", project);
  const client = useQueryClient();
  // Two reads that are said in the conversation: the server lets whoever reads the room ask for them.
  const mayTriage = useRoomAllowed(project, "product_triage");
  const mayPending = useRoomAllowed(project, "product_pending");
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
    // The report is a line of the conversation, which stays; a toast left after a few seconds.
    onSuccess: (out, name) => useReports.getState().say(project, name === "product_triage" ? "Triage" : "Waiting on you", out.message ?? ""),
  });
  // Told the room once the report is said, from the ask itself: a view the person has left since asks nothing.
  const ask = (name: string) => look.mutate(name, { onSuccess: () => onSaid() });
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
        {mayTriage && (
          <Button size="sm" busy={look.isPending && look.variables === "product_triage"} onClick={() => ask("product_triage")}>
            Triage the board
          </Button>
        )}
        {mayPending && (
          <Button size="sm" tier="quiet" busy={look.isPending && look.variables === "product_pending"} onClick={() => ask("product_pending")}>
            What is waiting on me
          </Button>
        )}
        <Link to="/p/$project/board" params={{ project }} className={s.whole}>
          The whole board
        </Link>
      </div>
      <Refused error={look.error} />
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
