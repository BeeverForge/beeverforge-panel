// The answers to one thing that needs a person, drawn the same wherever it is asked: on the card's
// red plate, in the Needs you column, on the line page. Why it is asked and which answers exist are
// the server's to say (`need` and `options`, on the inbox item or the job's row); this draws them.
import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Approval } from "../../api/actions";
import type { DecisionOption, EngineJob, GateLook, InboxItem } from "../../api/types";
import { Refusal } from "../../api/http";
import { q } from "../../api/queries";
import { useMay, type May } from "../../api/useMay";
import { useWords } from "../../api/words";
import { Refused } from "../../app/Refused";
import { SIGN_IN, signInAt, stepUpAt } from "../../app/signIn";
import { Button } from "../../ui/Button";
import { Dialog, DialogActions } from "../../ui/Dialog";
import { useFocusKept } from "../../ui/useFocusKept";
import { lookOf } from "./gate";
import facts from "./gateFacts.module.css";
import { isKept, keepRelease, takeKept, type KeptRelease } from "./keptRelease";
import { Looked } from "./Looked";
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

/** The question, in one sentence, for whichever kind of ask this is. `said` is `useOffers`'s, for what the server
 *  words: a decision's question is an agent's, and is asked as it was written, as the lines under a note are. */
export function questionOf(kind: string, need: InboxItem | undefined, job: EngineJob | undefined, said = (note: string) => note): string {
  const note = said(splitNote(need?.note || job?.action?.note || "").first);
  switch (kind) {
    case "decision":
      return need?.decision?.question || job?.action?.decision?.question || "A decision is waiting for your answer.";
    case "merge":
      return `The pull request waits for your review${note ? ` — ${note}` : ""}.`;
    case "approval": {
      // Where `look` is sent, the note only puts it into one sentence, and `Looked` says it with the
      // address as a link. An approval the server did not act on is said in the note's place, so the
      // note stays unless the job's own row says there was none.
      const repeated = lookOf(need, job) !== null && job !== undefined && !job.refused;
      return (!repeated && note) || "A production release waits for your approval.";
    }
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

interface Asked {
  project: string;
  issue: string;
}

/** An answer, for whoever the server says may give it: `action` is the row it runs. While that is being
 *  read, could not be read (the page says so once, `MayUnread`) or is a no, nothing is drawn (#333). */
function IfMay({ project, issue, action, children }: Asked & { action: string; children: React.ReactNode }) {
  return useMay(project, action, { card: issue }).state === "allowed" ? children : null;
}

/** The release, for whoever may ask for it. The core's answer is about the person signed in. Where nobody
 *  is, it is a no, and the core still takes an approver's own login and password with the release
 *  (`_old_way_approval` in `actions/__init__.py`, at `contract/core-ref`). So where nobody is signed in,
 *  the dialog is offered for as long as it leads somewhere: to a sign-in this deployment has, or to that
 *  login, while the catalogue lists the two. A catalogue that could not be read is the dialog's to say,
 *  and it offers no form for one. `asked` keeps that read for a card that waits for a release. */
function useRelease({ project, issue }: Asked, asked: boolean): May {
  const may = useMay(project, "approve_prod", { card: issue });
  const me = useQuery(q.whoami()).data;
  const nobody = may.state === "refused" && me?.known === false;
  const catalogue = useQuery({ ...q.actions(), enabled: asked && nobody && !me?.logout });
  if (!nobody) return may;
  // Counted, and not its error alone: the dialog asks again as it opens, and the read forgets that it failed.
  if (me?.logout || (!catalogue.data && catalogue.errorUpdateCount > 0)) return { state: "allowed" };
  if (!catalogue.data) return { state: "unknown" };
  const row = catalogue.data.find((r) => r.name === "approve_prod");
  const takes = [...(row?.required ?? []), ...(row?.optional ?? [])];
  return LOGIN.every((p) => takes.includes(p)) ? { state: "allowed" } : may;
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
  const [kept, setKept] = useState<KeptRelease | null>(null);
  // What the open dialog asked for was refused, so it keeps the sentence, and what was typed, until the
  // person closes it (#338).
  const [refused, setRefused] = useState(false);
  const onClose = () => {
    setDialog(null);
    setKept(null);
    setRefused(false);
  };
  const onRefused = () => setRefused(true);
  const row = useFocusKept<HTMLDivElement>(a.gate.error);
  // What an answer was refused with is about the question it answered: it goes once the card asks another.
  const { reset } = a.decide;
  useEffect(() => reset(), [kind, reset]);
  const t = { project, issue };
  const release = useRelease(t, kind === "approval" || dialog === "approve");
  const adjust = useMay(project, "adjust", { card: issue });
  const stop = useMay(project, "stop", { card: issue });
  const openRelease = () => {
    setKept(takeKept(project, issue));
    setDialog("approve");
  };
  // Back from signing in again for a release: its dialog opens once more, as it was left, once the server
  // has said that this person may ask for it, and what was kept is dropped if they may not. Taken by the
  // first place that draws this job's answers, so the card and Needs you do not both open it.
  const mayRelease = release.state;
  useEffect(() => {
    if (kind !== "approval" || (mayRelease !== "allowed" && mayRelease !== "refused") || !isKept(project, issue)) return;
    const left = takeKept(project, issue);
    if (mayRelease === "refused") return;
    // Not a state derived from another: it is read out of the tab's storage, once.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKept(left);
    setDialog("approve");
  }, [kind, project, issue, mayRelease]);
  // A no that comes while a dialog is open takes it down, with what was typed in it, unless it came of what
  // the dialog itself asked. An answer already sent goes on, and its outcome is said as ever. While what this
  // person may do is only being read again, the dialog stays, and what was typed with it.
  if (dialog && !refused && { adjust, approve: release, stop }[dialog].state === "refused") onClose();
  const busy = Boolean(pending);

  // The dialogs stay drawn while an answer travels: closed at once, one that is refused would lose
  // what was typed in it (#66), and the sentence the server refuses with has nowhere to be said.
  const dialogs = (
    <>
      {dialog === "adjust" && <AdjustDialog {...t} may={adjust.state === "allowed"} left={job?.action?.adjusts_left} onRefused={onRefused} onClose={onClose} />}
      {dialog === "approve" && <ApproveDialog {...t} may={release.state !== "refused"} title={need?.title ?? job?.title ?? ""} look={lookOf(need, job)} kept={kept} onRefused={onRefused} onClose={onClose} />}
      {dialog === "stop" && <StopDialog {...t} may={stop.state === "allowed"} onRefused={onRefused} onClose={onClose} />}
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
  const sendBack = adjust.state === "allowed" && job?.action?.hears_adjust === true && (job.action.adjusts_left ?? 0) > 0 && (
    <Button size="sm" title="one more agent pass on the same branch and pull request, against your own words" data-focus-key={`answer:${project}#${issue}:adjust`} onClick={() => setDialog("adjust")}>
      {words.gate.get("adjust")?.label ?? "Adjust"}…
    </Button>
  );

  const skip = (
    <IfMay {...t} action="skip">
      <ConfirmInline label="Skip" confirm="Skip — free the floor" onConfirm={() => a.decide.mutate({ ...t, action: "skip" })} />
    </IfMay>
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
          <IfMay {...t} action="resume">
            {opts.map((o) => option(o))}
          </IfMay>
          {sendBack}
          {skip}
        </>
      ) : (
        <>
          <IfMay {...t} action="resume">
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
          </IfMay>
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
        const answer =
          key === "discard" ? (
            <ConfirmInline
              label={label}
              title={o.consequence}
              confirm="Close the PR unmerged"
              note="Nothing is deleted: the branch and its commits stay, so this can be picked up again."
              onConfirm={() => a.gate.mutate({ ...t, answer: key })}
            />
          ) : key === "adjust" ? (
            <Button size="sm" title={o.consequence} data-focus-key={`answer:${project}#${issue}:adjust`} onClick={() => setDialog("adjust")}>
              {label}…
            </Button>
          ) : (
            <Button size="sm" tier={key === "merge" ? "primary" : "plain"} title={o.consequence} onClick={() => a.gate.mutate({ ...t, answer: key })}>
              {label}
            </Button>
          );
        // The name the server offered is the action it runs (`/api/act/<answer>`), and the one asked about.
        return (
          <IfMay key={key} {...t} action={key}>
            {answer}
          </IfMay>
        );
      });
      break;
    }
    case "approval":
      if (release.state === "allowed")
        body = (
          <Button size="sm" tier="primary" className={s.wraps} data-focus-key={`answer:${project}#${issue}:approve`} onClick={openRelease}>
            {/* "May", as the dialog says it: somebody whose last proof is recent enough is asked for none. */}
            Review and release…{release.stepUp && " (may ask for proof it is you)"}
          </Button>
        );
      // Drawn, where any other refused answer is not: the card says that production waits, and this says
      // that somebody else gives it. Reached by the keyboard, so that the reason is read with it.
      else if (release.state === "refused")
        body = (
          <>
            <Button size="sm" aria-disabled="true" aria-describedby={`${uid}-refused`} data-focus-key={`answer:${project}#${issue}:approve`}>
              Review and release…
            </Button>
            <span id={`${uid}-refused`} className={s.why}>
              {release.why ?? "The server does not let you approve this release, and gave no reason."}
            </span>
          </>
        );
      break;
    case "rate_limit":
      body = (
        <>
          <IfMay {...t} action="resume">
            <Button size="sm" tier="primary" onClick={() => a.decide.mutate({ ...t, action: "resume" })}>
              Retry now
            </Button>
          </IfMay>
          {skip}
        </>
      );
      break;
    case "wedged":
      body = stop.state === "allowed" && (
        <Button size="sm" tier="primary" data-focus-key={`answer:${project}#${issue}:stop`} onClick={() => setDialog("stop")}>
          Stop…
        </Button>
      );
      break;
    default:
      body = (
        <>
          <IfMay {...t} action="resume">
            <Button size="sm" tier="primary" title="re-run the card from the top — fix the card first if it said why" onClick={() => a.decide.mutate({ ...t, action: "resume" })}>
              Retry from the top
            </Button>
          </IfMay>
          {sendBack}
          {skip}
        </>
      );
  }

  return (
    <>
      <div ref={row} tabIndex={-1} className={s.row} data-plate={onPlate} data-compact={compact}>
        {body}
        {/* A gate's own refusal is said by `GateFacts`, beside this. */}
        <Refused error={a.decide.error} />
      </div>
      {dialogs}
    </>
  );
}

/** `may` is false while what this person may do is read again, and once it is refused: what is typed stays,
 *  and nothing is sent. */
interface Asking {
  may: boolean;
  onRefused: () => void;
  onClose: () => void;
}

function AdjustDialog({ project, issue, may, left, onRefused, onClose }: Asked & Asking & { left?: number }) {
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
          if (!may || !text.trim() || a.gate.isPending) return;
          // Closed only once the server has taken it: a refusal leaves the words where they were.
          a.gate.mutate({ project, issue, answer: "adjust", instruction: text.trim() }, { onSuccess: onClose, onError: onRefused });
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
        <Refused error={a.gate.error} />
        <DialogActions>
          <Button tier="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button tier="primary" type="submit" disabled={!may || !text.trim()} busy={a.gate.isPending}>
            Send back
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function StopDialog({ project, issue, may, onRefused, onClose }: Asked & Asking) {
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
          if (!may || a.stop.isPending) return;
          a.stop.mutate({ project, issue, reason: why.trim() }, { onSuccess: onClose, onError: onRefused });
        }}
      >
        <label className={s.label} htmlFor="stop-why">
          Why (written on the card, optional)
        </label>
        <input id="stop-why" className={s.input} value={why} onChange={(e) => setWhy(e.target.value)} />
        <Refused error={a.stop.error} />
        <DialogActions>
          <Button tier="quiet" onClick={onClose}>
            Keep it running
          </Button>
          <Button tier="primary" type="submit" disabled={!may} busy={a.stop.isPending}>
            Stop the job
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** Every parameter an approval by login is made of. */
const LOGIN = ["approver", "password"];

/** The release, asked for as the server approves it: by the person signed in, or with an approver's
 *  login and password where it still needs those. Which one is the catalogue's to say (`approve_prod`
 *  in `/api/v1/actions`), never a version number or a guess: a wrong one posts a password to a server
 *  that ignores it, or leaves out one it needs. */
function ApproveDialog({ project, issue, title, look, kept, ...asking }: Asked & Asking & { title: string; look: GateLook | null; kept: KeptRelease | null }) {
  const catalogue = useQuery(q.actions());
  const me = useQuery(q.whoami());
  const row = catalogue.data?.find((r) => r.name === "approve_prod");
  const required = row?.required ?? [];
  const takes = [...required, ...(row?.optional ?? [])];
  const form = (as: ReleaseAs) => <ReleaseForm project={project} issue={issue} kept={kept} as={as} {...asking} />;

  let body: React.ReactNode;
  if (catalogue.isPending) body = <p className={s.hint}>Reading how a release is approved here…</p>;
  else if (!row)
    body = (
      <div className={s.refusal} role="alert">
        {catalogue.isError ? `How a release is approved here could not be read: ${catalogue.error.message}.` : "This server's list of actions names no production approval, so how it approves one is not known."}{" "}
        <button type="button" className={s.link} disabled={catalogue.isFetching} onClick={() => void catalogue.refetch()}>
          Read again
        </button>
      </div>
    );
  else if (LOGIN.every((p) => required.includes(p))) body = form({ by: "login" });
  // Only until it is first answered: a read that failed is pending again each time it is asked again, and
  // the form would be taken down with what was typed in it.
  else if (me.isPending && !me.isFetched) body = <p className={s.hint}>Reading who is signed in…</p>;
  else if (me.data?.known === false)
    // Nobody is signed in. The core names a `logout` only where the deployment has a sign-in to end, so
    // one that is named means a person can sign in, and is sent there. Where none is, the login and the
    // password stay for as long as the server takes them: they may be the only way to approve.
    body = !me.data.logout && LOGIN.every((p) => takes.includes(p)) ? (
      form({ by: "login" })
    ) : (
      <p className={s.hint}>
        A production release is approved by a named person: sign in with your own credential.{" "}
        <a className={s.link} href={signInAt(SIGN_IN, here()) ?? undefined}>
          Sign in
        </a>
      </p>
    );
  else body = form({ by: "person", id: me.data?.id ?? "", name: me.data?.display || me.data?.id || "the person signed in", takes });

  return (
    <Dialog open onOpenChange={(o) => !o && asking.onClose()} title={`Release #${issue} to production`} description={title} width={480}>
      {/* Above whichever form or sentence follows: what is being released is judged first. */}
      {look && (
        <div className={`${facts.facts} ${s.looked}`} data-ground="page">
          <Looked look={look} />
        </div>
      )}
      {body}
    </Dialog>
  );
}

/** The page to come back to after signing in. */
const here = () => location.pathname + location.search;

type ReleaseAs = { by: "login" } | { by: "person"; id: string; name: string; takes: string[] };

function ReleaseForm({ project, issue, kept, as, may: mayAsk, onRefused, onClose }: Asked & Asking & { kept: KeptRelease | null; as: ReleaseAs }) {
  const a = useAnswer();
  const info = useQuery(q.promote(project, issue));
  const person = as.by === "person";
  const may = useMay(project, "approve_prod");
  const [approver, setApprover] = useState("");
  const [password, setPassword] = useState("");
  const [picked, setVersion] = useState<string | null>(kept?.version || null);
  // What the field showed when the cursor went into it: a suggestion that lands while somebody is in
  // the field stays out of it, or it is typed onto (#503).
  const [held, setHeld] = useState<string | null>(null);
  const [comment, setComment] = useState(kept?.comment ?? "");
  // Whether this person's own password is asked for: only once the server refused without it.
  const [proving, setProving] = useState(false);
  const bumps = info.data?.suggestions ?? {};
  // The patch bump is the suggestion until the person picks or types another.
  const version = picked ?? held ?? bumps.patch ?? "";
  const keep = () => keepRelease({ project, issue, version, comment });
  const stepUp = may.state === "allowed" && may.stepUp === true;
  // The server answered, and names no proof it could ask for: only an answer rules one out.
  const noProof = may.state === "refused" || (may.state === "allowed" && may.stepUp === false);
  // The core's page reads this much of the sentence and no more: an answer of this route carries no
  // field that says it (`_raise_unless_ok` sends the sentence alone).
  const again = person && a.approve.error instanceof Error && a.approve.error.message.includes("step_up=1");

  const approval = (): Approval => {
    if (!person) return { approver, password, version, comment };
    if (!proving || !password) return { version, comment };
    // Under the person's own id the core reads the password as their own proof first, and then, for
    // somebody whose sign-in has no password, against the approver store. `proof` is only the first,
    // and is what is left once a server's catalogue no longer lists the two.
    return as.id && LOGIN.every((p) => as.takes.includes(p)) ? { approver: as.id, password, version, comment } : { proof: password, version, comment };
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (a.approve.isPending || !mayAsk) return;
        // Closed only once the server has accepted the release: a refusal (a wrong password, an
        // approver who may not) leaves every field as it was, to be corrected and sent again.
        a.approve.mutate(
          { project, issue, ...approval() },
          {
            onSuccess: onClose,
            onError: (error) => {
              onRefused();
              if (!(error instanceof Refusal)) return;
              // The session ended: `AuthGate` is already leaving for the sign-in page.
              if (error.status === 401 && (error.body as { login?: string } | null)?.login) keep();
              // Refused, and not for want of a newer sign-in: where a proof is asked for, it is a
              // password. Not offered where the server says it asks for none.
              if (person && error.status === 403 && !error.message.includes("step_up=1") && !noProof) setProving(true);
            },
          },
        );
      }}
    >
      {as.by === "person" && (
        <p className={s.hint}>
          Approving as {as.name}
          {/* "May": the mark says only that this deployment has a step-up. A person whose last proof is
              recent enough is asked for nothing, and one with a password is asked for that. */}
          {stepUp && <span className={s.note}>You may be asked to prove it is you again before this release counts.</span>}
        </p>
      )}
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
        <input aria-label="Version to release" className={s.input} value={version} onFocus={() => setHeld(version)} onBlur={() => setHeld(null)} onChange={(e) => setVersion(e.target.value)} />
      </fieldset>
      {!person && (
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
      )}
      <label className={s.field}>
        <span className={s.label}>Comment (optional)</span>
        <textarea className={s.textarea} rows={2} placeholder="release notes" value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      <Refused error={a.approve.error}>
        {again && (
          <>
            {" "}
            <a className={s.link} href={stepUpAt(here())} onClick={keep}>
              Sign in again
            </a>
            : you come back to this page, with the version and the comment as they are.
          </>
        )}
      </Refused>
      {proving && (
        <label className={s.field}>
          <span className={s.label}>Your password, if the server asked for it</span>
          <input className={s.input} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
      )}
      <DialogActions>
        <Button tier="quiet" onClick={onClose}>
          Not now
        </Button>
        <Button tier="primary" type="submit" disabled={!mayAsk || !version || (!person && (!approver || !password))} busy={a.approve.isPending}>
          Release {version}
        </Button>
      </DialogActions>
    </form>
  );
}
