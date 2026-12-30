// A project's board, as its tracker holds it: the server names the columns and where each card is.
// A person moves cards into the queue or back to the backlog; the columns after that are the
// factory's, and the server says so if a card is dropped there.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import type { BoardCard, ColumnWindow } from "../../api/types";
import { WhoUnread } from "../../app/WhoUnread";
import { useAllowed } from "../../api/useMay";
import { useScope } from "../../api/scope";
import { useWords } from "../../api/words";
import { ago, useNow } from "../../live/clock";
import { Button, Note, Skeleton } from "../../ui/Button";
import { focusLost } from "../../ui/returnFocus";
import { useBoardWrites } from "./useBoard";
import { RereadNote } from "./RereadNote";
import { rememberedLabels, rememberLabels } from "./boardFilter";
import { queueOf, roleOf, type ColumnRole } from "./columns";
import { CardDrawer } from "./CardDrawer";
import { CardForm } from "./CardForm";
import { PrDrawer } from "./PrDrawer";
import { TechLeadDoor } from "../line/TechLeadDoor";
import s from "./board.module.css";

export function BoardPage() {
  const { said } = useOffers();
  const { project } = useParams({ from: "/p/$project/board" });
  const search = useSearch({ from: "/p/$project/board" });
  const navigate = useNavigate({ from: "/p/$project/board" });
  // The delivered cards read past the window, from which one: none while Done shows its window. It
  // is the page's own, so the open card and the label filter stay as they are while it changes.
  const [pastWindow, setPastWindow] = useState<{ project: string; offset: number } | null>(null);
  const done = pastWindow?.project === project ? pastWindow.offset : undefined;
  const board = useQuery({
    ...q.board(project, undefined, undefined, done),
    // The page that was there stays until the next one has come: Done is not drawn as loading.
    // Only for this project: another project's board is not drawn under it while its own is read.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === project ? previous : undefined),
    refetchInterval: (query) => {
      const secs = query.state.data?.poll_seconds;
      return secs && secs > 0 ? secs * 1000 : false;
    },
  });
  const writes = useBoardWrites(project);
  // Each control asks for its own action (#331): a person may be let open a card and not move one.
  const creates = useAllowed(project, "card_create");
  const moves = useAllowed(project, "card_move");
  // Said only once the server has named a product-only credential: a board whose credential is
  // still being asked offers nothing too, and is not told it is read only (#435). Nor is a person the
  // server lets change nothing here: what they may do is the server's answer, and it is not about
  // their sign-in.
  const { productOnly } = useScope();
  const words = useWords();
  const [asked, setAsked] = useState(false);
  // Display only: which labels the person chose. Nothing here is written to a card.
  // Kept per project in this browser, so it is still applied on return; the state names its project
  // so a move to another project's Board reads that project's memory, not this one's.
  const [held, setHeld] = useState(() => ({ project, labels: rememberedLabels(project) }));
  const chosen = held.project === project ? held.labels : rememberedLabels(project);
  const setChosen = (next: string[] | ((cur: string[]) => string[])) =>
    setHeld((h) => {
      const cur = h.project === project ? h.labels : rememberedLabels(project);
      return { project, labels: typeof next === "function" ? next(cur) : next };
    });
  useEffect(() => rememberLabels(project, chosen), [project, chosen]);
  // A finger that moves at once is scrolling the board: a touch lifts a card only after it is held on
  // it, so a swipe that starts on a card never moves the card to another column.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const now = useNow();

  const columns = board.data?.columns ?? null;
  const cards = board.data?.cards ?? null;
  const present = [...new Set((cards ?? []).flatMap((c) => c.labels ?? []))].sort();
  const toggle = (l: string) => setChosen((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));
  const active = chosen.filter((l) => present.includes(l));
  const visible = (c: BoardCard) => active.length === 0 || (c.labels ?? []).some((l) => active.includes(l));
  // A chosen label the board no longer carries is dropped, so it cannot return unasked.
  // Not while a page past the window is read: its cards carry other labels, and a label the page
  // does not show is not one the board no longer carries.
  if (cards !== null && done === undefined && !board.isPlaceholderData && active.length !== chosen.length) setChosen(active);
  const windows = board.data?.windows;
  const doneWindow = windows ? (windows.done ?? null) : undefined;
  const readPage = (offset: number | null) => setPastWindow(offset === null ? null : { project, offset });
  const open = (ref: string) => void navigate({ search: { card: ref } });
  const closeDrawer = () => void navigate({ search: {} });

  const moved = useRef("");
  // A move that was refused is drawn back, which takes the focus off the page again (#338).
  const move = (issue: string, column: string) => {
    moved.current = issue;
    writes.move.mutate({ issue, column }, { onError: () => void (moved.current = issue) });
  };
  const onDragEnd = (e: DragEndEvent) => {
    if (!moves) return;
    const ref = String(e.active.id);
    const to = e.over?.id ? String(e.over.id) : null;
    const card = cards?.find((c) => c.ref === ref);
    if (!to || !card || card.column === to) return;
    move(ref, to);
  };

  const moveBy = (card: BoardCard, step: -1 | 1) => {
    if (!columns || !moves) return;
    const i = columns.indexOf(card.column ?? "");
    const next = columns[i + step];
    if (next) move(card.ref ?? "", next);
  };

  // Give the moved card focus once, when the board repaints with it; a later poll leaves focus be, and so
  // does this where the person has taken it elsewhere meanwhile.
  useEffect(() => {
    if (!moved.current) return;
    const el = document.querySelector<HTMLElement>(`[data-card="${moved.current}"]`);
    if (!el) return;
    if (focusLost()) el.focus();
    moved.current = "";
  }, [board.data]);

  return (
    <div className={s.page}>
      <header className={s.head}>
        <div className={s.titles}>
          <h1>Board</h1>
          {/* READ ONLY, AND WHY (#435, the core's `paintBoard`): a product credential reads its board
              and changes nothing on it, so nothing here is moved, added or closed. A card opens in
              the board's own drawer, read only, as the core's page does since its #482. */}
          {productOnly && <p className={s.readOnly}>Read only — this sign-in is for the product, so the board is read here and not changed.</p>}
        </div>
        <div className={s.headActions}>
          <TechLeadDoor project={project} />
          <span className={s.poll}>{board.data?.poll_seconds ? `Read every ${board.data.poll_seconds}s` : board.data ? "Read on change" : ""}</span>
          {/* Busy only for a read somebody asked for: the board's own polling never flickers it. */}
          <Button icon="refresh" tier="quiet" onClick={() => (setAsked(true), void board.refetch().finally(() => setAsked(false)))} busy={asked}>
            Read again
          </Button>
          {creates && (
            <Button icon="plus" tier="primary" onClick={() => void navigate({ search: { create: true } })}>
              New card
            </Button>
          )}
        </div>
      </header>

      {/* A credential that could not be read is not guessed at either way (#302): the board offers no
          change (`useMay`), and says so, with a way to ask again. Not while an earlier answer still
          stands. An open drawer says it instead: it is modal, and this is inert under it. */}
      {!search.card && !search.pr && <WhoUnread so="so this board is read only: nothing on it can be moved, added or closed until it is read again." />}
      <RereadNote read={board} what="board" />
      {board.isPending ? (
        <div className={s.columns} aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={s.column}>
              <Skeleton w="50%" h={14} />
              <Skeleton w="100%" h={74} style={{ marginTop: 12 }} />
              <Skeleton w="100%" h={74} style={{ marginTop: 8 }} />
            </div>
          ))}
        </div>
      ) : board.data?.board === false ? (
        <Note>No board on this project — its tracker has no board this panel can show.</Note>
      ) : !columns && board.data?.why ? (
        // READ, AND NO COLUMNS: not a read that failed, so not "could not be read". The server's
        // sentence says why nothing can be placed and which command makes the columns.
        <Note tone="alarm" icon="alert">
          {said(board.data.why)}
        </Note>
      ) : !columns || !cards ? (
        <Note tone="alarm" icon="alert">
          The board could not be read — this is not evidence that it is empty. {board.error instanceof Error ? board.error.message : "Read it again in a moment."}
        </Note>
      ) : (
        <>
          {board.data?.pickup_column && !queueOf(board.data) && (
            <Note tone="alarm" icon="alert">
              Pickup reads the column “{board.data.pickup_column}”, which this board does not have, so no card here will be picked up.
            </Note>
          )}
          {present.length > 0 && (
            <div className={s.filter} role="group" aria-label="Filter by label">
              {present.map((l) => (
                <button key={l} type="button" className={s.filterChip} aria-pressed={active.includes(l)} onClick={() => toggle(l)}>
                  {l}
                </button>
              ))}
              {active.length > 0 && (
                <Button tier="quiet" size="sm" onClick={() => setChosen([])}>
                  Clear filter
                </Button>
              )}
            </div>
          )}
          <DndContext sensors={moves ? sensors : []} onDragEnd={onDragEnd} accessibility={{ screenReaderInstructions: { draggable: "Enter opens the card. The left and right arrow keys move it to the next column." } }}>
            <div className={s.columns}>
              {columns.map((col) => (
                <Column key={col} name={col} role={roleOf(words, board.data, col)} cards={cards.filter((c) => c.column === col && visible(c))} total={cards.filter((c) => c.column === col).length} window={doneWindow} paging={{ busy: board.isPlaceholderData, read: readPage }} now={now} onOpen={open} onMove={moveBy} moves={moves} />
              ))}
            </div>
          </DndContext>
        </>
      )}

      {/* ONE DRAWER PER CARD: a draft, a reason or an edit belongs to the card it was begun on, so
          opening another card (from the find box, or Back) starts a drawer of its own. */}
      {search.card && <CardDrawer key={`${project}\u0000${search.card}`} project={project} cardRef={search.card} listed={cards?.find((c) => c.ref === search.card)} preview={Boolean(search.preview)} onClose={closeDrawer} />}
      {search.pr && <PrDrawer project={project} pr={search.pr} onClose={closeDrawer} />}
      {search.create && <CardForm project={project} board={board.data} onClose={closeDrawer} onCreated={open} />}
    </div>
  );
}

function Column({ name, role, cards, total, window, paging, now, onOpen, onMove, moves }: { name: string; role: ColumnRole; cards: BoardCard[]; total: number; window?: DoneWindow | null; paging: { busy: boolean; read: (offset: number | null) => void }; now: number; onOpen: (ref: string) => void; onMove: (c: BoardCard, step: -1 | 1) => void; moves: boolean }) {
  const { setNodeRef, isOver, active } = useDroppable({ id: name, disabled: !moves });
  const hidden = cards.length === 0 && total > 0;
  // Done is read through a window: the header says what the server says of it, and never a count
  // of what was read as if it were all there is. `undefined`: this server says nothing of a window.
  const windowed = role.key === "done" && window !== undefined;
  return (
    <section ref={setNodeRef} className={s.column} data-stage={role.key || undefined} data-over={isOver || undefined} data-dragging={moves && active ? (role.person ? "open" : "factory") : undefined} aria-label={windowed ? `${name}, ${window?.said ?? "delivered cards could not be counted"}` : hidden ? `${name}, ${total} cards, none shown by the label filter` : `${name}, ${cards.length} cards`}>
      <header className={s.colHead} title={role.hint || undefined}>
        <span className={s.colDot} />
        <h2>{name}</h2>
        {role.queue && <span className={s.colPickup}>Pickup</span>}
        {!windowed && <span className={s.colCount}>{cards.length}/{total}</span>}
      </header>
      {windowed && (
        <div className={s.doneWindow} data-part="window">
          <p>{window ? window.said : "The delivered cards could not be counted - this is not evidence that none were delivered."}</p>
          <DonePaging window={window ?? null} paging={paging} />
        </div>
      )}
      {moves && active && !role.person && <p className={s.factoryHint}>{role.key ? "The factory moves cards here" : "Mapped to no stage — a card cannot be moved here"}</p>}
      <ol className={s.cards}>
        {cards.length === 0 ? (
          <li className={s.colEmpty}>{hidden ? "No card in this column carries the chosen labels" : role.queue ? "Empty — the next pickup has nothing to take" : "Read fine — nothing here"}</li>
        ) : (
          cards.map((c) => <Card key={c.ref} card={c} now={now} onOpen={onOpen} onMove={onMove} moves={moves} />)
        )}
      </ol>
    </section>
  );
}

/** BoardRead.windows.done: what Done shows and how much there is. */
type DoneWindow = ColumnWindow;

/** Where the window holds less than the whole column, the next page of delivered cards. */
function DonePaging({ window, paging }: { window: DoneWindow | null; paging: { busy: boolean; read: (offset: number | null) => void } }) {
  if (!window) return null;
  const step = window.at_most ?? 30;
  const offset = window.offset ?? 0;
  const all = window.days == null;
  const less = !all && (window.total == null || window.total > (window.shown ?? 0));
  if (!all && !less) return null;
  return (
    <div className={s.donePaging}>
      {less && (
        <Button size="sm" tier="quiet" busy={paging.busy} onClick={() => paging.read(0)}>
          Show every delivered card
        </Button>
      )}
      {all && offset > 0 && (
        <Button size="sm" tier="quiet" busy={paging.busy} onClick={() => paging.read(Math.max(0, offset - step))}>
          Newer
        </Button>
      )}
      {all && window.more && (
        <Button size="sm" tier="quiet" busy={paging.busy} onClick={() => paging.read(offset + step)}>
          Older
        </Button>
      )}
      {all && (
        <Button size="sm" tier="quiet" busy={paging.busy} onClick={() => paging.read(null)}>
          Only the recent ones
        </Button>
      )}
    </div>
  );
}

function Card({ card, now, onOpen, onMove, moves }: { card: BoardCard; now: number; onOpen: (ref: string) => void; onMove: (c: BoardCard, step: -1 | 1) => void; moves: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: card.ref ?? "", disabled: !moves });
  const style = transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined;
  return (
    <li ref={setNodeRef} style={style} className={s.card} data-dragging={isDragging || undefined}>
      <button
        type="button"
        className={s.cardBtn}
        data-card={card.ref}
        data-focus-key={`card:${card.ref}`}
        onClick={() => onOpen(card.ref ?? "")}
        onKeyDown={(e) => {
          if (moves && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
            e.preventDefault();
            onMove(card, e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
        {...(moves ? attributes : {})}
        {...(moves ? listeners : {})}
      >
        <span className={s.cardTop}>
          <span className={s.ref}>#{card.ref}</span>
          {card.updated_at && <span className={s.when}>{ago(card.updated_at, now)}</span>}
        </span>
        <span className={s.cardTitle}>{card.title}</span>
        {!!card.labels?.length && (
          <span className={s.labels}>
            {card.labels.map((l) => (
              <span key={l}>{l}</span>
            ))}
          </span>
        )}
      </button>
    </li>
  );
}
