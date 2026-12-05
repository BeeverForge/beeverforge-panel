// A project's board, as its tracker holds it: the server names the columns and where each card is.
// A person moves cards into the queue or back to the backlog; the columns after that are the
// factory's, and the server says so if a card is dropped there.
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { q } from "../../api/queries";
import type { BoardCard } from "../../api/types";
import { useWords } from "../../api/words";
import { ago, useNow } from "../../live/clock";
import { Button, Note, Skeleton } from "../../ui/Button";
import { useBoardWrites } from "./useBoard";
import { queueOf, roleOf, type ColumnRole } from "./columns";
import { CardDrawer } from "./CardDrawer";
import { CardForm } from "./CardForm";
import { PrDrawer } from "./PrDrawer";
import s from "./board.module.css";

export function BoardPage() {
  const { project } = useParams({ from: "/p/$project/board" });
  const search = useSearch({ from: "/p/$project/board" });
  const navigate = useNavigate({ from: "/p/$project/board" });
  const board = useQuery({
    ...q.board(project),
    refetchInterval: (query) => {
      const secs = query.state.data?.poll_seconds;
      return secs && secs > 0 ? secs * 1000 : false;
    },
  });
  const writes = useBoardWrites(project);
  const words = useWords();
  const [asked, setAsked] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const now = useNow();

  const columns = board.data?.columns ?? null;
  const cards = board.data?.cards ?? null;
  const labels = [...new Set((cards ?? []).flatMap((c) => c.labels ?? []))].sort();
  const toggleLabel = (l: string) => setChosen((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));
  // A chosen label no card carries any more (the board was read again) filters nothing.
  const active = chosen.filter((l) => labels.includes(l));
  const shownCards = cards && active.length ? cards.filter((c) => c.labels?.some((l) => active.includes(l))) : cards;
  const open = (ref: string) => void navigate({ search: { card: ref } });
  const closeDrawer = () => void navigate({ search: {} });

  const onDragEnd = (e: DragEndEvent) => {
    const ref = String(e.active.id);
    const to = e.over?.id ? String(e.over.id) : null;
    const card = cards?.find((c) => c.ref === ref);
    if (!to || !card || card.column === to) return;
    writes.move.mutate({ issue: ref, column: to });
  };

  const moveBy = (card: BoardCard, step: -1 | 1) => {
    if (!columns) return;
    const i = columns.indexOf(card.column ?? "");
    const next = columns[i + step];
    if (next) writes.move.mutate({ issue: card.ref ?? "", column: next });
  };

  // Keep the dropped card's focus after the board repaints.
  useEffect(() => {
    if (!writes.move.variables) return;
    document.querySelector<HTMLElement>(`[data-card="${writes.move.variables.issue}"]`)?.focus();
  }, [board.data, writes.move.variables]);

  return (
    <div className={s.page}>
      <header className={s.head}>
        <div className={s.titles}>
          <h1>Board</h1>
        </div>
        <div className={s.headActions}>
          <span className={s.poll}>{board.data?.poll_seconds ? `Read every ${board.data.poll_seconds}s` : board.data ? "Read on change" : ""}</span>
          {/* Busy only for a read somebody asked for: the board's own polling never flickers it. */}
          <Button icon="refresh" tier="quiet" onClick={() => (setAsked(true), void board.refetch().finally(() => setAsked(false)))} busy={asked}>
            Read again
          </Button>
          <Button icon="plus" tier="primary" onClick={() => void navigate({ search: { create: true } })}>
            New card
          </Button>
        </div>
      </header>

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
          {board.data.why}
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
          {labels.length > 0 && (
            <div className={s.filter} role="group" aria-label="Filter by label">
              {labels.map((l) => (
                <button key={l} type="button" className={s.filterBtn} aria-pressed={active.includes(l)} onClick={() => toggleLabel(l)}>
                  {l}
                </button>
              ))}
              {active.length > 0 && (
                <Button tier="quiet" onClick={() => setChosen([])}>
                  Clear
                </Button>
              )}
            </div>
          )}
          <DndContext sensors={sensors} onDragEnd={onDragEnd} accessibility={{ screenReaderInstructions: { draggable: "Enter opens the card. The left and right arrow keys move it to the next column." } }}>
            <div className={s.columns}>
              {columns.map((col) => (
                <Column key={col} name={col} role={roleOf(words, board.data, col)} cards={(shownCards ?? []).filter((c) => c.column === col)} now={now} onOpen={open} onMove={moveBy} />
              ))}
            </div>
          </DndContext>
        </>
      )}

      {/* ONE DRAWER PER CARD: a draft, a reason or an edit belongs to the card it was begun on, so
          opening another card (from the find box, or Back) starts a drawer of its own. */}
      {search.card && <CardDrawer key={`${project}\u0000${search.card}`} project={project} cardRef={search.card} preview={Boolean(search.preview)} onClose={closeDrawer} />}
      {search.pr && <PrDrawer project={project} pr={search.pr} onClose={closeDrawer} />}
      {search.create && <CardForm project={project} board={board.data} onClose={closeDrawer} />}
    </div>
  );
}

function Column({ name, role, cards, now, onOpen, onMove }: { name: string; role: ColumnRole; cards: BoardCard[]; now: number; onOpen: (ref: string) => void; onMove: (c: BoardCard, step: -1 | 1) => void }) {
  const { setNodeRef, isOver, active } = useDroppable({ id: name });
  return (
    <section ref={setNodeRef} className={s.column} data-stage={role.key || undefined} data-over={isOver || undefined} data-dragging={active ? (role.person ? "open" : "factory") : undefined} aria-label={`${name}, ${cards.length} cards`}>
      <header className={s.colHead} title={role.hint || undefined}>
        <span className={s.colDot} />
        <h2>{name}</h2>
        <span className={s.colCount}>{cards.length}</span>
      </header>
      {active && !role.person && <p className={s.factoryHint}>{role.key ? "The factory moves cards here" : "Mapped to no stage — a card cannot be moved here"}</p>}
      <ol className={s.cards}>
        {cards.length === 0 ? (
          <li className={s.colEmpty}>{role.queue ? "Empty — the next pickup has nothing to take" : "Read fine — nothing here"}</li>
        ) : (
          cards.map((c) => <Card key={c.ref} card={c} now={now} onOpen={onOpen} onMove={onMove} />)
        )}
      </ol>
    </section>
  );
}

function Card({ card, now, onOpen, onMove }: { card: BoardCard; now: number; onOpen: (ref: string) => void; onMove: (c: BoardCard, step: -1 | 1) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: card.ref ?? "" });
  const style = transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined;
  return (
    <li ref={setNodeRef} style={style} className={s.card} data-dragging={isDragging || undefined}>
      <button
        type="button"
        className={s.cardBtn}
        data-card={card.ref}
        onClick={() => onOpen(card.ref ?? "")}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            onMove(card, e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
        {...attributes}
        {...listeners}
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

