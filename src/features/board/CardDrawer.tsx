// One card, opened beside its board: what it asks for, its thread, its preview, and what a person
// may still do to it. The words on the controls are the server's (`catalog.card_view`).
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { noAnswer } from "../../api/http";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import type { BoardCard } from "../../api/types";
import { useScope } from "../../api/scope";
import { useAllowed } from "../../api/useMay";
import { MayUnread } from "../../app/MayUnread";
import { WhoUnread } from "../../app/WhoUnread";
import { ago, exactly, useNow } from "../../live/clock";
import { Dialog, DialogActions } from "../../ui/Dialog";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Markdown } from "../../ui/Markdown";
import { EngineLink, engineReadOf } from "../../ui/EngineLink";
import { useEngine, useInbox } from "../../live/useLiveQueries";
import { useBoardWrites } from "./useBoard";
import { AskAgain } from "./AskAgain";
import { RereadNote } from "./RereadNote";
import { queueOf } from "./columns";
import { CardForm } from "./CardForm";
import { Answers, kindOf, questionOf } from "../answer/Answers";
import { Evidence } from "../answer/Evidence";
import { OpensRuns } from "../line/OpensRuns";
import { DecisionFacts } from "../answer/DecisionFacts";
import { GateFacts } from "../answer/GateFacts";
import { ParkedStop } from "./ParkedStop";
import { Preview } from "./Preview";
import { previewUnit } from "./previewUnit";
import { AskTheProduct } from "../../app/AskTheProduct";
import { cameTo, whyNoAnswer } from "../../app/notDone";
import { Refused } from "../../app/Refused";
import s from "./board.module.css";
import f from "../answer/answers.module.css";

export function CardDrawer({ project, cardRef, listed, preview, onClose }: { project: string; cardRef: string; /** The card as the page lists it, which may be on a page of delivered cards the drawer's own read of the board does not hold. */ listed?: BoardCard; preview: boolean; onClose: () => void }) {
  const { said } = useOffers();
  const ref = cardRef.replace(/^#/, "");
  // The read takes the reference as the board gave it; a key such as `PROJ-12` must not gain a `#`
  // that a tracker's URL would take for a fragment.
  // The board's own read (shared with the page behind) says whether, and how often, to poll; the
  // drawer follows it so a new comment shows without reopening. Unset or zero: read once.
  const board = useQuery(q.board(project));
  const secs = board.data?.poll_seconds;
  const read = useQuery({ ...q.board(project, ref), refetchInterval: secs && secs > 0 ? secs * 1000 : false });
  // The jobs, what waits on a person, a run's line and its engine are the floor's: a product
  // credential reads the card and is not asked about the floor or sent to it (#247).
  const floor = useScope().floor;
  const engine = useEngine(floor);
  // The engine lists a card's newest run first; that run's workflow is what the card's link opens.
  const run = (engine.data?.jobs ?? []).find((j) => j.project === project && j.issue === ref);
  // The inbox's own item for this card (same project, same reference) is what asks a person; with
  // no item, or an inbox not read, nothing is offered.
  const inbox = useInbox(floor);
  // Once a read has failed, older cached data is not trusted: nothing is offered.
  const need = inbox.isError ? undefined : inbox.data?.find((it) => it.project === project && String(it.issue) === ref);
  const waitingJob = run?.status === "running" ? run : undefined;
  const needKind = need ? (kindOf(need, waitingJob) ?? "impediment") : null;
  const writes = useBoardWrites(project);
  // EACH CONTROL ASKS FOR ITS OWN ACTION, ON THIS CARD (#331), and is absent where the server does not
  // say yes: a person may be let comment on a card and not close it.
  const on = { card: ref };
  const moves = useAllowed(project, "card_move", on);
  const edits = useAllowed(project, "card_edit", on);
  const closes = useAllowed(project, "card_close", on);
  const removes = useAllowed(project, "card_remove", on);
  const reopens = useAllowed(project, "card_reopen", on);
  const comments = useAllowed(project, "card_comment", on);
  const now = useNow();
  const [reasonFor, setReasonFor] = useState<null | "close" | "remove">(null);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [editing, setEditing] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [refusal, setRefusal] = useState("");
  // A save the server refused keeps the form, with its sentence and what was typed, until it is closed.
  const [unsaved, setUnsaved] = useState(false);
  const placed = useRef<HTMLSpanElement>(null);
  // Set when a move this drawer asked for has landed; focus follows once the card is drawn in its new column.
  const [focusPlaced, setFocusPlaced] = useState(false);
  const c = read.data?.card;
  const words = c?.words ?? {};
  // The server refuses Edit and Reopen on a card the product role opened.
  const byProduct = Boolean(c?.opened_by_product);

  // Where the board holds this card, and the queue it could go to: only an open card nobody has
  // started, still in the backlog, is offered the move. The server has the last word on a move.
  const onBoard = board.data?.cards?.find((x) => x.ref === ref) ?? listed;
  const column = onBoard?.column ?? "";
  // What the board says of the areas the card touches, in the server's sentence: a card the board
  // read does not carry them when the server had nothing to say.
  const areas = onBoard && (onBoard.areas?.length || onBoard.areas_said) ? onBoard : undefined;
  const queue = queueOf(board.data);
  const queueable = Boolean(moves && queue && column && column === board.data?.backlog_column && c?.open !== false && !c?.started);
  const editable = edits && c?.open !== false && !c?.started && !byProduct;
  const closable = closes && c?.open !== false;
  const removable = removes && c?.open !== false && !c?.started;
  const reopenable = reopens && c?.open === false && !byProduct;
  // A comment box over a thread nobody could read invites a second telling of what may already have
  // been said: it is offered only where the thread was read.
  const commentable = comments && Array.isArray(c?.comments);
  // One that was refused stays where it was written, with the server's sentence.
  const unposted = writes.comment.isError && Boolean(comment);
  const queueIt = () => {
    if (!queue) return;
    writes.move.mutate(
      { issue: ref, column: queue },
      {
        onSuccess: () => (setQueueing(false), setFocusPlaced(true)),
        onError: (e) => {
          setQueueing(false);
          // With no answer it may have moved: the board is read again (`useBoardWrites`), and says where it is.
          if (noAnswer(e)) setRefusal(`It is not known whether #${ref} went to ${queue}: ${whyNoAnswer(e)}. The board is read again, and shows where it is.`);
          else setRefusal(`#${ref} stays in ${column} — ${cameTo(e) || "it did not say why"}`);
        },
      },
    );
  };

  useEffect(() => {
    if (focusPlaced && queue && column === queue) placed.current?.focus();
  }, [focusPlaced, column, queue]);

  // The form stays in the page while it is open, and draws itself only while the card may be edited: what
  // was typed outlives an answer that changes, and until then the card is what is drawn.
  const form = editing && c && <CardForm key={ref} project={project} board={board.data} editing={{ ref, title: c.title ?? "", body: c.body ?? "" }} onRefused={() => setUnsaved(true)} onClose={() => (setEditing(false), setUnsaved(false))} />;
  if (form && (edits || unsaved)) return <>{form}</>;
  // The question of Close or Remove, once its answer was refused, stays as the form does.
  const ending = reasonFor === "remove" ? { ...writes.remove, may: removes } : { ...writes.close, may: closes };
  const askWhy = (what: "close" | "remove") => {
    writes[what].reset();
    setReasonFor(what);
  };

  const drawer = (
    <Dialog open onOpenChange={(o) => !o && onClose()} variant="drawer" title={c?.title ? `#${ref} — ${c.title}` : `#${ref}`} tools={<AskTheProduct project={project} about={`#${ref}`} />}>
      <WhoUnread so="so this card is read only, and what the floor knows of it is not asked for, until it is read again." />
      <MayUnread />
      <RereadNote read={read} what="card" />
      {read.isPending ? (
        <div className={s.drawerBody}>
          <Skeleton w="40%" h={14} />
          <Skeleton w="100%" h={120} />
        </div>
      ) : !c || c.readable === false ? (
        <Note tone="alarm" icon="alert">
          This card could not be read. {read.error instanceof Error ? read.error.message : ""}
          <AskAgain read={read} />
        </Note>
      ) : (
        <div className={s.drawerBody}>
          <div className={s.cardMeta}>
            <span className={s.stateChip} data-state={c.state}>
              {c.state === "open" ? "open" : c.state ?? "?"}
            </span>
            {column && (
              // The queue button's stand-in once the card is in the queue: the confirm dialog's focus
              // return (src/ui/returnFocus.ts) finds it by the key they share (#179). Only then: a
              // refused move draws the button again, and focus belongs on it.
              <span ref={placed} tabIndex={-1} role="status" className={s.sub} data-focus-key={queue && column === queue ? `queue:${ref}` : undefined}>
                In {column}
              </span>
            )}
            {c.opened_by_product && <span className={s.sub}>opened by the product role from {c.opened_by_product}</span>}
            {c.started &&
              (floor ? (
                <Link to="/p/$project" params={{ project }} className={s.heldBy}>
                  {c.finished ? "Finished by the factory" : "A job holds this card — see it on its line"}
                </Link>
              ) : (
                <span className={s.sub}>{c.finished ? "Finished by the factory" : "A job holds this card"}</span>
              ))}
            {c.started && floor && <EngineLink href={run?.temporal_url} hint={engine.data?.ui_hint} read={engineReadOf(engine)} what={`run #${ref}`} label="Engine" iconAfter size={12} className={s.engineChip} offClassName={s.engineOff} />}
          </div>

          {/* For whoever is not shown the floor, where a stop is said and answered. Not for everybody the
              board is read only for: that is anybody while what they may do is being read, and each
              ask lists the product's cards again. */}
          {!floor && <ParkedStop project={project} cardRef={ref} />}

          {areas && (
            <p className={s.areas} data-part="areas">
              {!!areas.areas?.length && (
                <span className={s.labels} aria-label="Areas this card touches">
                  {areas.areas.map((a) => (
                    <span key={a}>{a}</span>
                  ))}
                </span>
              )}
              {areas.areas_said && <span className={s.sub}>{areas.areas_said}</span>}
            </p>
          )}

          {inbox.isError && (
            <p className={s.sub}>
              What waits on this card could not be read.
              <AskAgain read={inbox} />
            </p>
          )}
          {/* The question for whoever reads the card, and each answer for who may give it (`Answers`). */}
          {need && needKind && (
            <div className={s.needAsk}>
              <p className={s.sub}>{questionOf(needKind, need, waitingJob, said)}</p>
              <Evidence need={need} job={waitingJob} />
              {needKind === "decision" && <DecisionFacts need={need} job={waitingJob} />}
              <GateFacts project={project} issue={ref} need={need} job={waitingJob} atMerge={needKind === "merge"} onCard />
              <Answers project={project} issue={ref} kind={needKind} need={need} job={waitingJob} />
            </div>
          )}

          {c.body ? <Markdown>{c.body}</Markdown> : <p className={s.sub}>This card has no description.</p>}

          {(editable || queueable || closable || removable || reopenable) && (
            <div className={s.controls}>
              {editable && (
                <Button size="sm" icon="edit" onClick={() => setEditing(true)}>
                  Edit
                </Button>
              )}
              {queueable && queue && (
                <Button size="sm" tier="primary" icon="plus" data-focus-key={`queue:${ref}`} onClick={() => (writes.move.reset(), setQueueing(true))}>
                  Add to {queue}
                </Button>
              )}
              {closable && (
                <Button size="sm" tier="quiet" onClick={() => askWhy("close")}>
                  {words.close ?? "Close card"}
                </Button>
              )}
              {removable && (
                <Button size="sm" tier="quiet" onClick={() => askWhy("remove")}>
                  {words.remove ?? "Remove from the board"}
                </Button>
              )}
              {reopenable && (
                <Button size="sm" busy={writes.reopen.isPending} onClick={() => writes.reopen.mutate({ issue: ref })}>
                  Reopen
                </Button>
              )}
            </div>
          )}
          <Refused error={writes.move.error} said={refusal} />
          <Refused error={writes.reopen.error} />
          {/* What Close and Remove do here, in the server's words: said beside them, as the core's page
              does, and not to a person who is offered neither or on a card already closed. */}
          {words.note && (closable || removable) && <p className={s.sub}>{words.note}</p>}
          {c.open === false && byProduct && <p className={s.sub}>This card was opened by the product role: ask the product role to reopen it.</p>}
          {commentable && c.open !== false && c.started && <p className={s.sub}>A job has started this card: say it on the thread below, which the job reads.</p>}

          {/* For everybody who reads the floor, whatever they may do to it. A credential for the product area
              alone is walked into a preview from its own room (`PreviewWalk`). */}
          {floor && <Preview project={project} unit={previewUnit(ref)} card={ref} autoOpen={preview} walk={preview} />}

          <section>
            <h3 className={s.h3}>Thread</h3>
            {c.comments === null || c.comments === undefined ? (
              <Note tone="alarm">The thread could not be read — this is not the same as no comments.</Note>
            ) : c.comments.length === 0 ? (
              <p className={s.sub}>No comments yet.</p>
            ) : (
              <ol className={s.thread}>
                {c.comments.map((m, i) => (
                  <Comment key={i} author={m.author} at={m.created_at} body={m.body ?? ""} now={now} />
                ))}
              </ol>
            )}
            {(commentable || unposted) && (
              <form
                className={s.commentBox}
                onSubmit={(e) => {
                  e.preventDefault();
                  const sent = comment;
                  if (!sent.trim() || !commentable) return;
                  // A post that lands clears the draft it sent, and only that: text typed while it
                  // was on its way is the person's next comment. A drawer opened on another card is
                  // another drawer, which this post's answer never reaches.
                  writes.comment.mutate({ issue: ref, message: sent.trim() }, { onSuccess: () => setComment((typed) => (typed === sent ? "" : typed)) });
                }}
              >
                <label htmlFor="comment" className="sr-only">
                  Comment on #{ref}
                </label>
                <textarea id="comment" className={f.textarea} rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Say it on the card — a job that resumes reads its comments." aria-describedby="comment-note" />
                <Refused error={writes.comment.error} />
                {commentable && (
                  <Button type="submit" size="sm" disabled={!comment.trim()} busy={writes.comment.isPending}>
                    Post comment
                  </Button>
                )}
                <p id="comment-note" className={s.commentNote}>
                  A posted comment cannot be edited or deleted from here: the tracker is asked to post and to read, and nothing else. A correction is a new comment, which is also what makes it visible to the factory.
                </p>
              </form>
            )}
          </section>
        </div>
      )}

      {queueing && queue && moves && (
        <Dialog open onOpenChange={(o) => !o && setQueueing(false)} title={`Add #${ref} to ${queue}?`} description={`${queue} is where pickup looks: the factory may start #${ref} as soon as it is the next card, and a run spends money.`}>
          <DialogActions>
            <Button tier="quiet" onClick={() => setQueueing(false)}>
              {words.cancel ?? "Cancel"}
            </Button>
            <Button tier="primary" busy={writes.move.isPending} onClick={queueIt}>
              Add to {queue}
            </Button>
          </DialogActions>
        </Dialog>
      )}

      {reasonFor && (ending.may || ending.isError) && (
        <Dialog open onOpenChange={(o) => !o && setReasonFor(null)} title={reasonFor === "close" ? (words.close ?? "Close card") : (words.remove ?? "Remove from the board")} description={reasonFor === "close" ? words.ask_close : words.ask_remove}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reason.trim() || !ending.may || ending.isPending) return;
              ending.mutate({ issue: ref, reason: reason.trim() }, { onSuccess: () => (setReasonFor(null), setReason(""), reasonFor === "remove" && onClose()) });
            }}
          >
            <label className={f.label} htmlFor="reason">
              {words.reason ?? "Why? (one line)"}
            </label>
            <input id="reason" className={f.input} value={reason} onChange={(e) => setReason(e.target.value)} />
            <Refused error={ending.error} />
            <DialogActions>
              <Button tier="quiet" onClick={() => setReasonFor(null)}>
                {words.cancel ?? "Cancel"}
              </Button>
              <Button tier="primary" type="submit" disabled={!reason.trim() || !ending.may} busy={ending.isPending}>
                {words.confirm ?? "Confirm"}
              </Button>
            </DialogActions>
          </form>
        </Dialog>
      )}
    </Dialog>
  );
  return (
    <>
      {form}
      <OpensRuns>{drawer}</OpensRuns>
    </>
  );
}

// An app's login on a forge ends in `[bot]` (the core's page reads the same mark).
const BOT = /\[bot\]$/;

/** One comment as the tracker holds it: who wrote it (a bot marked as one, nobody named as
 *  nobody), exactly when, and its text with the lines it was written on. */
function Comment({ author, at, body, now }: { author?: string | null; at?: string | null; body: string; now: number }) {
  const bot = Boolean(author && BOT.test(author));
  return (
    <li>
      <div className={s.commentHead}>
        <b>{author ? author.replace(BOT, "") : "unattributed"}</b>
        {bot && <span className={s.botMark}>bot</span>}
        {at && (
          <time dateTime={at}>
            {[exactly(at), ago(at, now)].filter(Boolean).join(" · ")}
          </time>
        )}
      </div>
      <Markdown breaks>{body}</Markdown>
    </li>
  );
}
