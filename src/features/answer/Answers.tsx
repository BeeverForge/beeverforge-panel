// The answers to one thing that needs a person, drawn the same wherever it is asked: on the card's
// red plate, in the Needs you column, on the line page. Why it is asked and which answers exist are
// the server's to say (`need` and `options`, on the inbox item or the job's row); this draws them.
import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DecisionOption, EngineJob, InboxItem } from "../../api/types";
import { q } from "../../api/queries";
import { useWords } from "../../api/words";
import { Button } from "../../ui/Button";
import { Dialog, DialogActions } from "../../ui/Dialog";
import { jobKey, usePending } from "./pending";
import { useAnswer } from "./useAnswer";
import s from "./answers.module.css";

/** Why a card needs a person, as the server says: on the inbox's item, or on the job's own row
 *  while the inbox is not read. `null` when nobody is asked. */
export const kindOf = (need: InboxItem | undefined, job: EngineJob | undefined): string | null => need?.kind || job?.need || null;

/** A note is a first line, which is the question, and the lines under it, which are what the server
 *  kept to back it up (a failing check, its step, a link to the run, an excerpt of its log). The
 *  first line is the first one with words in it. */
export function splitNote(note: string): { first: string; rest: string[] } {
  const lines = note.split(/\r?\n/);
  const at = lines.findIndex((l) => l.trim());
  if (at < 0) return { first: "", rest: [] };
  const rest = lines.slice(at + 1);
  while (rest.length && !rest.at(-1)?.trim()) rest.pop();
  return { first: (lines[at] ?? "").trim(), rest };
}

/** The lines under the question, as the server wrote them; none when the note is one line. */
export const evidenceOf = (need: InboxItem | undefined, job: EngineJob | undefined): string[] => splitNote(need?.note || job?.action?.note || "").rest;

/** The question, in one sentence, for whichever kind of ask this is. */
export function questionOf(kind: string, need: InboxItem | undefined, job: EngineJob | undefined): string {
  const note = splitNote(need?.note || job?.action?.note || "").first;
  switch (kind) {
    case "decision":
      return need?.decision?.question || job?.action?.decision?.question || "A decision is waiting for your answer.";
    case "merge":
      return `The pull request waits for your review${note ? ` — ${note}` : ""}.`;
    case "approval":
      return note || "A production release waits for your approval.";
    case "rate_limit":
      return `Paused on a usage limit${note ? ` — ${note}` : ""}. It retries by itself.`;
    case "wedged":
      return "Running for hours with no gate and no park — only Stop frees the floor.";
    default:
      return note || "It stopped and will not restart by itself.";
  }
}

/** A button that asks once more before it ends something — inline, never a modal. */
function ConfirmInline({ label, confirm, note, title, onConfirm, disabled }: { label: string; confirm: string; note?: string; title?: string; onConfirm: () => void; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    // Long enough to read what is kept before deciding.
    const id = window.setTimeout(() => setArmed(false), note ? 8000 : 4000);
    return () => window.clearTimeout(id);
  }, [armed, note]);
  return (
    <>
      <Button
        tier={armed ? "plain" : "quiet"}
        size="sm"
        disabled={disabled}
        title={title}
        className={armed ? s.armed : undefined}
        onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}
        aria-live="polite"
      >
        {armed ? confirm : label}
      </Button>
      {/* What the answer leaves alone, said before it is given: the asking is only fair if it does. */}
      {armed && note && (
        <span className={s.armedNote} role="status">
          {note}
        </span>
      )}
    </>
  );
}

interface Props {
  project: string;
  issue: string;
  kind: string;
  need?: InboxItem;
  job?: EngineJob;
  /** On the red plate the buttons are drawn for a red ground. */
  onPlate?: boolean;
  /** On a strip, whose answers stay one row: a decision's options are buttons alone, and the
   *  strip's folded `DecisionFacts` lists what each one does. */
  compact?: boolean;
}

export function Answers({ project, issue, kind, need, job, onPlate, compact }: Props) {
  const pending = usePending((st) => st.byJob[jobKey(project, issue)]);
  const a = useAnswer();
  const words = useWords();
  const uid = useId();
  const [dialog, setDialog] = useState<null | "adjust" | "approve" | "stop">(null);
  const t = { project, issue };
  const busy = Boolean(pending);

  // The dialogs stay drawn while an answer travels: closed at once, one that is refused would lose
  // what was typed in it (#66), and the sentence the server refuses with has nowhere to be said.
  const dialogs = (
    <>
      {dialog === "adjust" && <AdjustDialog {...t} left={job?.action?.adjusts_left} onClose={() => setDialog(null)} />}
      {dialog === "approve" && <ApproveDialog {...t} title={need?.title ?? job?.title ?? ""} onClose={() => setDialog(null)} />}
      {dialog === "stop" && <StopDialog {...t} onClose={() => setDialog(null)} />}
    </>
  );
  if (pending) {
    return (
      <>
        <div className={s.row} data-plate={onPlate}>
          <span className={s.sending} role="status">
            <span className={s.spinner} aria-hidden="true" />
            {pending.label}…
          </span>
        </div>
  
        {dialogs}
      </>
    );
  }

  // A park is not the merge gate and brings no list with `adjust` in it: the job says on its own row
  // that it hears one there, and how many passes are left. Any other park refuses it.
  const sendBack = job?.action?.hears_adjust === true && (job.action.adjusts_left ?? 0) > 0 && (
    <Button size="sm" title="one more agent pass on the same branch and pull request, against your own words" data-focus-key={`answer:${project}#${issue}:adjust`} onClick={() => setDialog("adjust")}>
      {words.gate.get("adjust")?.label ?? "Adjust"}…
    </Button>
  );

  let body: React.ReactNode = null;
  switch (kind) {
    // A running job that did not answer: whether it waits for a person is not known, and the
    // server's item carries no `answer`. The sentence is said by whoever draws the ask.
    case "unread":
      return dialogs;
    case "decision": {
      const opts = need?.decision?.options ?? job?.action?.decision?.options ?? [];
      const rec = need?.decision?.default ?? job?.action?.decision?.default;
      const skip = <ConfirmInline label="Skip" confirm="Skip — free the floor" onConfirm={() => a.decide.mutate({ ...t, action: "skip" })} />;
      const option = (o: DecisionOption, described?: string) => {
        const recommended = o.recommended || o.key === rec;
        return (
          <Button
            key={o.key}
            size="sm"
            tier={recommended ? "primary" : "plain"}
            aria-describedby={described}
            disabled={busy}
            onClick={() => a.decide.mutate({ ...t, action: "resume", choice: o.key, label: `${o.key} · ${o.label}` })}
          >
            {o.key} · {o.label}
            {recommended && <span className="sr-only"> (recommended)</span>}
          </Button>
        );
      };
      // What an option does is the reason to pick it, so it is printed beside its button, where
      // a touch screen and a keyboard read it too. A hover title reached neither (#77).
      body = compact ? (
        <>
          {opts.map((o) => option(o))}
          {sendBack}
          {skip}
        </>
      ) : (
        <>
          <ul className={s.options}>
            {opts.map((o, i) => {
              const said = o.consequence?.trim();
              const id = `${uid}-consequence-${i}`;
              return (
                <li key={o.key} className={s.option}>
                  {option(o, said ? id : undefined)}
                  {said && (
                    <span id={id} className={s.consequence}>
                      {said}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {sendBack}
          {skip}
        </>
      );
      break;
    }
    case "merge": {
      // The inbox's list, or the same list on the job's own row: which answers exist at this gate
      // is the server's to say.
      const opts = need?.options?.length ? need.options : (job?.options ?? []);
      body = opts.map((o) => {
        const key = o.key;
        const label = o.label ?? words.gate.get(key)?.label ?? key;
        if (key === "discard")
          return (
            <ConfirmInline
              key={key}
              label={label}
              title={o.consequence}
              confirm="Close the PR unmerged"
              note="Nothing is deleted: the branch and its commits stay, so this can be picked up again."
              onConfirm={() => a.gate.mutate({ ...t, answer: key })}
            />
          );
        if (key === "adjust")
          return (
            <Button key={key} size="sm" title={o.consequence} data-focus-key={`answer:${project}#${issue}:adjust`} onClick={() => setDialog("adjust")}>
              {label}…
            </Button>
          );
        return (
          <Button key={key} size="sm" tier={key === "merge" ? "primary" : "plain"} title={o.consequence} onClick={() => a.gate.mutate({ ...t, answer: key })}>
            {label}
          </Button>
        );
      });
      break;
    }
    case "approval":
      body = (
        <Button size="sm" tier="primary" data-focus-key={`answer:${project}#${issue}:approve`} onClick={() => setDialog("approve")}>
          Review and release…
        </Button>
      );
      break;
    case "rate_limit":
      body = (
        <>
          <Button size="sm" tier="primary" onClick={() => a.decide.mutate({ ...t, action: "resume" })}>
            Retry now
          </Button>
          <ConfirmInline label="Skip" confirm="Skip — free the floor" onConfirm={() => a.decide.mutate({ ...t, action: "skip" })} />
        </>
      );
      break;
    case "wedged":
      body = (
        <Button size="sm" tier="primary" data-focus-key={`answer:${project}#${issue}:stop`} onClick={() => setDialog("stop")}>
          Stop…
        </Button>
      );
      break;
    default:
      body = (
        <>
          <Button size="sm" tier="primary" title="re-run the card from the top — fix the card first if it said why" onClick={() => a.decide.mutate({ ...t, action: "resume" })}>
            Retry from the top
          </Button>
          {sendBack}
          <ConfirmInline label="Skip" confirm="Skip — free the floor" onConfirm={() => a.decide.mutate({ ...t, action: "skip" })} />
        </>
      );
  }

  return (
    <>
      <div className={s.row} data-plate={onPlate}>
        {body}
      </div>
      {dialogs}
    </>
  );
}

function AdjustDialog({ project, issue, left, onClose }: { project: string; issue: string; left?: number; onClose: () => void }) {
  const a = useAnswer();
  const [text, setText] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Send #${issue} back for one more pass`}
      description={`One more agent pass on the same branch and pull request, against your own words.${left != null ? ` ${left} pass${left === 1 ? "" : "es"} left.` : ""}`}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || a.gate.isPending) return;
          // Closed only once the server has taken it: a refusal leaves the words where they were.
          a.gate.mutate({ project, issue, answer: "adjust", instruction: text.trim() }, { onSuccess: onClose });
        }}
      >
        <label className={s.label} htmlFor="adjust-text">
          What should change
        </label>
        {/* No limit is set here: the server refuses an instruction that is too long, in a sentence
            that names its size and its ceiling, and this box repeating the ceiling would be a
            second definition of it. A browser's own cut of a longer paste is silent, and what it
            cuts is what is sent. */}
        <textarea
          id="adjust-text"
          className={s.textarea}
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-describedby="adjust-count"
          placeholder="The empty week should still download a file with the header row."
        />
        <div className={s.count} id="adjust-count">
          {text.length} character{text.length === 1 ? "" : "s"} — all of it reaches the agent
        </div>
        <Refusal error={a.gate.error} />
        <DialogActions>
          <Button tier="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button tier="primary" type="submit" disabled={!text.trim()} busy={a.gate.isPending}>
            Send back
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** What the server refused with, in its own words, inside the dialog that asked: closing on a
 *  refusal would lose what was typed, and a toast is gone before it is read. */
function Refusal({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className={s.refusal} role="alert">
      {error instanceof Error && error.message ? error.message : "The server refused it and did not say why."}
    </p>
  );
}

function StopDialog({ project, issue, onClose }: { project: string; issue: string; onClose: () => void }) {
  const a = useAnswer();
  const [why, setWhy] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Stop #${issue}?`}
      description="This ends the job and frees the floor. It does not resume: the card stays on the board and a fresh job starts from the beginning, so whatever this run had in flight is lost."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          a.stop.mutate({ project, issue, reason: why.trim() });
          onClose();
        }}
      >
        <label className={s.label} htmlFor="stop-why">
          Why (written on the card, optional)
        </label>
        <input id="stop-why" className={s.input} value={why} onChange={(e) => setWhy(e.target.value)} />
        <DialogActions>
          <Button tier="quiet" onClick={onClose}>
            Keep it running
          </Button>
          <Button tier="primary" type="submit">
            Stop the job
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function ApproveDialog({ project, issue, title, onClose }: { project: string; issue: string; title: string; onClose: () => void }) {
  const a = useAnswer();
  const info = useQuery(q.promote(project, issue));
  const [approver, setApprover] = useState("");
  const [password, setPassword] = useState("");
  const [picked, setVersion] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const bumps = info.data?.suggestions ?? {};
  // The patch bump is the suggestion until the person picks or types another.
  const version = picked ?? bumps.patch ?? "";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Release #${issue} to production`} description={title} width={480}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (a.approve.isPending) return;
          // Closed only once the server has accepted the release: a refusal (a wrong password, an
          // approver who may not) leaves every field as it was, to be corrected and sent again.
          a.approve.mutate({ project, issue, approver, password, version, comment }, { onSuccess: onClose });
        }}
      >
        <p className={s.hint}>
          {info.isPending ? "Reading the latest release…" : info.isError ? (
            <>
              The latest release could not be read — {info.error.message}. Nothing here says which version is in production, so check it before choosing one.{" "}
              <button type="button" className={s.link} onClick={() => void info.refetch()}>
                Read it again
              </button>
            </>
          ) : info.data?.latest_tag ? (
            `In production now: ${info.data.latest_tag}`
          ) : (
            "No release has been tagged yet."
          )}
        </p>
        <fieldset className={s.bumps}>
          <legend className={s.label}>Version</legend>
          <div className={s.segs}>
            {(["patch", "minor", "major"] as const).map((k) =>
              bumps[k] ? (
                <label key={k} className={s.seg} data-on={version === bumps[k]}>
                  <input type="radio" name="bump" value={bumps[k]!} checked={version === bumps[k]} onChange={() => setVersion(bumps[k]!)} />
                  <span>{k}</span>
                  <b>{bumps[k]}</b>
                </label>
              ) : null,
            )}
          </div>
          <input aria-label="Version to release" className={s.input} value={version} onChange={(e) => setVersion(e.target.value)} />
        </fieldset>
        <div className={s.pair}>
          <label className={s.field}>
            <span className={s.label}>Approver login</span>
            <input className={s.input} autoComplete="username" value={approver} onChange={(e) => setApprover(e.target.value)} required />
          </label>
          <label className={s.field}>
            <span className={s.label}>Password</span>
            <input className={s.input} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
        </div>
        <label className={s.field}>
          <span className={s.label}>Comment (optional)</span>
          <textarea className={s.textarea} rows={2} placeholder="release notes" value={comment} onChange={(e) => setComment(e.target.value)} />
        </label>
        <Refusal error={a.approve.error} />
        <DialogActions>
          <Button tier="quiet" onClick={onClose}>
            Not now
          </Button>
          <Button tier="primary" type="submit" disabled={!approver || !password || !version} busy={a.approve.isPending}>
            Release {version}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
