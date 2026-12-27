// A product's requirements on a page of their own, at the page's full width: what is valid today,
// narrowed by state, by who asked and by the words typed, with a count; what was replaced or dropped
// kept behind its own view, read-only, each saying what replaced it or why it was dropped. A
// requirement opens in place to what it says (`RequirementText`) and where its cards are on the board.
//
// THE LIST IS THE PRODUCT ROOM'S OWN READ. The query key is the one the room's Requirements tab uses,
// so an accept or a drop made there is seen here at once, and the other way round. An opened
// requirement is a read of its own, made when it is opened.
//
// THE FILTERS LIVE IN THE ADDRESS, so a narrowed list or an opened requirement can be sent to
// somebody and survives a reload.
import { useState } from "react";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { act } from "../../api/actions";
import { isGatewayFailure, Refusal } from "../../api/http";
import type { ActResult } from "../../api/types";
import { useWords } from "../../api/words";
import { Button, Note, Skeleton } from "../../ui/Button";
import { capitalise } from "../../ui/text";
import { RequirementText } from "./RequirementText";
import { isArchived, reqName, shows, tally, UNRECORDED, type FiledCard, type Requirement, type RequirementsRead, type RequirementsSearch } from "./requirements";
import { useWhole, wholeKey } from "./whole";
import s from "./requirements.module.css";

const ROUTE = "/p/$project/product/requirements";

const said = (by: string) => (by === UNRECORDED ? "Not recorded" : by);

export function RequirementsPage() {
  const { project } = useParams({ from: ROUTE });
  const search = useSearch({ from: ROUTE });
  const navigate = useNavigate({ from: ROUTE });
  const client = useQueryClient();
  const read = useQuery({
    queryKey: ["product-act", "product_requirements", project, {}],
    queryFn: () => act("product_requirements", { project }, { reads: true }) as Promise<ActResult & { data?: RequirementsRead }>,
    staleTime: 10_000,
  });
  const [asked, setAsked] = useState(false);
  const rows = read.data?.data?.requirements;
  // The list and the requirement that is open: "Read again" is about what is on the page.
  const again = () => {
    setAsked(true);
    void Promise.all([read.refetch(), client.refetchQueries({ queryKey: wholeKey(project), type: "active" })]).finally(() => setAsked(false));
  };
  const set = (next: Partial<RequirementsSearch>) => void navigate({ search: (cur) => ({ ...cur, ...next }), replace: true });

  return (
    <div className={s.page}>
      <header className={s.head}>
        <div>
          <h1>Requirements</h1>
          <p className={s.lede}>What the product promises, as its context repository holds it.</p>
        </div>
        <div className={s.headActions}>
          <Link to="/p/$project/product" params={{ project }} className={s.room}>
            The product room
          </Link>
          <Button icon="refresh" tier="quiet" busy={asked} onClick={again}>
            Read again
          </Button>
        </div>
      </header>
      {read.isPending ? (
        <Loading />
      ) : !rows ? (
        <Unread error={read.error} said={read.data?.message} />
      ) : (
        <>
          {read.isError && (
            <Note tone="alarm" icon="alert">
              The requirements could not be read just now — what is shown is what was last read, and it may have changed ({read.error.message}).
            </Note>
          )}
          <List project={project} rows={rows} search={search} set={set} />
        </>
      )}
    </div>
  );
}

/** Shapes of what will land, and the same said in words for whoever does not see them. */
function Loading() {
  return (
    <div className={s.loading}>
      <span className="sr-only" role="status">
        Reading the requirements…
      </span>
      <Skeleton w={260} h={30} />
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} w="100%" h={58} />
      ))}
    </div>
  );
}

/** A read with no list: the server's refusal in its own sentence, or a failure said as one and never
 *  as an empty product. */
function Unread({ error, said }: { error: Error | null; said?: string }) {
  const refused = error instanceof Refusal && !isGatewayFailure(error);
  const why = error?.message || said || "it did not say why";
  return refused ? (
    <Note tone="alarm" icon="alert">
      The server refused to list the requirements: {why}
    </Note>
  ) : (
    <Note tone="alarm" icon="alert">
      The requirements could not be read — this is not evidence that there are none ({why}). Read them again in a moment.
    </Note>
  );
}

function List({ project, rows, search, set }: { project: string; rows: Requirement[]; search: RequirementsSearch; set: (next: Partial<RequirementsSearch>) => void }) {
  const opened = rows.find((r) => r.number === search.open);
  // A requirement opened by its address is shown in the half it belongs to, whatever the view said.
  const archived = opened ? isArchived(opened) : search.view === "archived";
  const half = rows.filter((r) => isArchived(r) === archived);
  const archivedCount = rows.filter(isArchived).length;
  const narrowing = { archived, state: search.state ?? "", by: search.by ?? "", text: search.q ?? "" };
  const matching = half.filter((r) => shows(r, narrowing));
  // The opened one stays in view even when a filter would hide it: it is the one being read. The
  // count is of what matches, and says the opened one apart.
  const kept = opened && !matching.includes(opened) ? opened : undefined;
  const shown = kept ? half.filter((r) => matching.includes(r) || r === kept) : matching;
  const narrowed = Boolean(narrowing.state || narrowing.by || narrowing.text.trim());
  const halfName = archived ? "archived" : "valid today";

  if (!rows.length) {
    return <Note>Nothing is written down for this product yet. Say what you need in the product room and it is drafted for you to confirm.</Note>;
  }
  return (
    <>
      <div className={s.filters}>
        <div className={s.views} role="group" aria-label="Which requirements">
          <button type="button" className={s.view} aria-pressed={!archived} onClick={() => set({ view: undefined, state: undefined, open: undefined })}>
            Valid today <span className={s.n}>{rows.length - archivedCount}</span>
          </button>
          <button type="button" className={s.view} aria-pressed={archived} onClick={() => set({ view: "archived", state: undefined, open: undefined })}>
            Archived <span className={s.n}>{archivedCount}</span>
          </button>
        </div>
        <input
          className={s.find}
          type="search"
          value={search.q ?? ""}
          onChange={(e) => set({ q: e.target.value || undefined })}
          placeholder="Search by number, title or who asked"
          aria-label="Search the requirements by number, title, who asked or why it was dropped"
        />
        <label className={s.pick}>
          <span>State</span>
          <select value={narrowing.state} onChange={(e) => set({ state: e.target.value || undefined })}>
            <option value="">Any state</option>
            {tally(half, (r) => r.status).map(([status, n]) => (
              <option key={status} value={status}>
                {status} ({n})
              </option>
            ))}
            {/* A state chosen in an address that no requirement here is in still says so. */}
            {narrowing.state && !half.some((r) => r.status === narrowing.state) && <option value={narrowing.state}>{narrowing.state} (0)</option>}
          </select>
        </label>
        <label className={s.pick}>
          <span>Asked by</span>
          <select value={narrowing.by} onChange={(e) => set({ by: e.target.value || undefined })}>
            <option value="">Anyone</option>
            {tally(half, (r) => r.asked_by || UNRECORDED).map(([by, n]) => (
              <option key={by} value={by}>
                {said(by)} ({n})
              </option>
            ))}
            {narrowing.by && !half.some((r) => (r.asked_by || UNRECORDED) === narrowing.by) && <option value={narrowing.by}>{said(narrowing.by)} (0)</option>}
          </select>
        </label>
        {narrowed && (
          <Button tier="quiet" size="sm" onClick={() => set({ state: undefined, by: undefined, q: undefined })}>
            Clear filters
          </Button>
        )}
      </div>
      <p className={s.count} role="status">
        {narrowed ? `Showing ${matching.length} of ${half.length} ${halfName}` : `${half.length} ${halfName}`}
        {kept ? `, and ${reqName(kept.number)}, open, which the filters would hide` : ""}
      </p>
      {archived && <p className={s.lede}>Replaced and dropped requirements are kept as their history, read-only: nothing is accepted, dropped or broken down from here.</p>}
      {!half.length ? (
        <Note>{archived ? "No requirement of this product was replaced or dropped." : "Every requirement of this product was replaced or dropped: see the archived ones."}</Note>
      ) : !shown.length ? (
        <Note>No requirement {halfName} matches these filters.</Note>
      ) : (
        <ol className={s.list} aria-label={archived ? "Archived requirements" : "Requirements valid today"}>
          {shown.map((r) => (
            <Row
              key={r.number}
              project={project}
              r={r}
              rows={rows}
              open={search.open === r.number}
              onToggle={() => set({ open: search.open === r.number ? undefined : r.number })}
              onGo={(n) => set({ open: n, view: undefined, state: undefined, by: undefined, q: undefined })}
            />
          ))}
        </ol>
      )}
    </>
  );
}

function Row({ project, r, rows, open, onToggle, onGo }: { project: string; r: Requirement; rows: Requirement[]; open: boolean; onToggle: () => void; onGo: (n: number) => void }) {
  const archived = isArchived(r);
  const detail = `req-${r.number}-detail`;
  const by = r.asked_by && r.asked_by !== UNRECORDED ? r.asked_by : "";
  return (
    <li className={s.row} data-archived={archived || undefined} data-open={open || undefined}>
      <button type="button" id={`req-${r.number}`} className={s.toggle} aria-expanded={open} aria-controls={open ? detail : undefined} onClick={onToggle}>
        <span className={s.no}>{reqName(r.number)}</span> <b className={s.title}>{r.title}</b>{" "}
        <span className={s.state} data-status={r.status}>
          {r.status}
        </span>
      </button>
      <p className={s.meta}>
        {[by && `asked by ${by}`, r.date, r.came_from_the_code && "read from the code — not a promise until someone accepts it"].filter(Boolean).join(" · ")}
      </p>
      {archived && <Fate r={r} rows={rows} onGo={onGo} />}
      {open && <Detail id={detail} project={project} r={r} rows={rows} onGo={onGo} />}
    </li>
  );
}

/** What became of an archived requirement, in the row's own words: what replaced it, or why it was
 *  dropped. A row that carries neither says what its status means, in the server's words. */
function Fate({ r, rows, onGo }: { r: Requirement; rows: Requirement[]; onGo: (n: number) => void }) {
  const words = useWords();
  if (r.superseded_by != null) {
    const next = rows.find((x) => x.number === r.superseded_by);
    // A replacement the list does not hold is named, not offered: there is nothing to open.
    return next ? (
      <p className={s.fate}>
        Replaced by{" "}
        <button type="button" className={s.go} onClick={() => onGo(next.number)}>
          {reqName(next.number)} — {next.title}
        </button>
      </p>
    ) : (
      <p className={s.fate}>Replaced by {reqName(r.superseded_by)}, which is not in this product's list.</p>
    );
  }
  if (r.dropped_reason) return <p className={s.fate}>{`${capitalise(r.status)}: ${r.dropped_reason}`}</p>;
  const meaning = words.requirementStatuses.get(r.status)?.meaning;
  return <p className={s.fate}>{`${capitalise(r.status)}${meaning ? ` — ${meaning}` : ""}. Its file names no replacement and gives no reason.`}</p>;
}

function Detail({ id, project, r, rows, onGo }: { id: string; project: string; r: Requirement; rows: Requirement[]; onGo: (n: number) => void }) {
  const replaced = rows.filter((x) => x.superseded_by === r.number);
  const affects = (r.affects ?? []).filter((a) => a && a !== "(not stated)");
  const read = useWhole(project, r.number);
  const whole = read.data?.data;
  return (
    <section id={id} className={s.detail} aria-label={`${reqName(r.number)} in detail`}>
      <RequirementText read={read} />
      <div className={s.beside}>
        <dl className={s.facts}>
          <dt>State</dt>
          <dd>{r.status}</dd>
          <dt>Asked by</dt>
          <dd>{said(r.asked_by || UNRECORDED)}</dd>
          {r.date && (
            <>
              <dt>Written down</dt>
              <dd>{r.date}</dd>
            </>
          )}
          {r.came_from_the_code && r.evidence && (
            <>
              <dt>Read from the code</dt>
              <dd>{r.evidence}</dd>
            </>
          )}
          {!!replaced.length && (
            <>
              <dt>Replaces</dt>
              <dd>
                {replaced.map((x, i) => (
                  <span key={x.number}>
                    {i ? ", " : ""}
                    <button type="button" className={s.go} onClick={() => onGo(x.number)}>
                      {reqName(x.number)} — {x.title}
                    </button>
                  </span>
                ))}
              </dd>
            </>
          )}
          {!!affects.length && (
            <>
              <dt>Affects</dt>
              <dd>
                <ul className={s.paths}>
                  {affects.map((a) => (
                    <li key={a}>
                      <code>{a.replace(/^`|`$/g, "")}</code>
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          )}
          {!!whole?.documents?.length && (
            <>
              <dt>Cites</dt>
              <dd>{whole.documents.map((d) => d.name).join(", ")}</dd>
            </>
          )}
        </dl>
        {/* The read whole names each card; until it answers, the row says where they are. */}
        <Cards project={project} r={r} cards={whole ? whole.cards : r.filed?.cards} />
      </div>
    </section>
  );
}

/** Where each card that executes the requirement is on the board, in the server's words for the
 *  column's stage; a board that could not be read is said, never drawn as no card. */
function Cards({ project, r, cards }: { project: string; r: Requirement; cards: FiledCard[] | null | undefined }) {
  const words = useWords();
  const left = r.filed?.left_out ?? [];
  return (
    <div className={s.cards}>
      <h2>Cards on the board</h2>
      {cards === null ? (
        <Note tone="alarm">The board could not be read, so where its cards are is not known.</Note>
      ) : !cards?.length ? (
        <Note>No card on the board executes it yet.</Note>
      ) : (
        <ul className={s.cardList}>
          {cards.map((c) => (
            <li key={c.ref}>
              <Link to="/p/$project/board" params={{ project }} search={{ card: c.ref.replace(/^#/, "") }} className={s.ref}>
                {c.ref}
              </Link>{" "}
              <span>
                {c.title ? `${c.title} · ` : ""}
                {words.stages.get(c.stage) ?? "In a column the factory has no stage for"}
                {c.closed ? " · closed" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!!left.length && (
        <>
          <p className={s.meta}>Its last breakdown did not file {left.length === 1 ? "this front" : `these ${left.length} fronts`}:</p>
          <ul className={s.cardList}>
            {left.map((f, i) => (
              <li key={i}>
                <b>{f.front}</b> — {f.why || "no short reason was recorded"}
                {f.found && f.found !== f.why ? ` · ${f.found}` : ""}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
