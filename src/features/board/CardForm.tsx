// A new card, or an edit of one nobody has started: written in the sections pickup reads, with the
// pickup gate's own verdict on the draft as it is written (`card_check`). A card is held in fields
// only when they hold the whole of it, as the server's parser reads it; otherwise it is edited as
// written, and nothing a person wrote is dropped by changing how it is shown (#70).
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import { useAllowed, useMay } from "../../api/useMay";
import { Refused } from "../../app/Refused";
import { Dialog, DialogActions } from "../../ui/Dialog";
import { Button, Skeleton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import {
  createdRef,
  isPartial,
  isUnconfirmed,
  readCard,
  useBoardWrites,
} from "./useBoard";
import {
  compose,
  draftFrom,
  EMPTY,
  holds,
  SCENARIO,
  sameDraft,
  type Draft,
} from "./cardBody";
import { queueOf } from "./columns";
import type { BoardCard, BoardRead } from "../../api/types";
import { toast } from "../../ui/toast";
import s from "./board.module.css";
import f from "../answer/answers.module.css";

/** Why a card stays as written: the form has no place for something in it, and writing it into
 *  fields would drop that on save. */
const AS_WRITTEN =
  "This text carries something the fields have no place for — front matter, a paragraph above the first heading, a heading they do not have or one written twice, a bullet wrapped over two lines, or a sentence under the criteria that is not a criterion — so it is edited as written rather than through fields that would drop part of it.";

/** How long the board is read again after a save whose answer was lost, before it is said unread. */
const READ_AGAIN_MS = 8000;

const said = (e: unknown) =>
  e instanceof Error && e.message ? e.message : "it did not say why";

/** Why the server was not asked how it reads a text: said where what it answers would have been. */
const NOT_ASKED = "you may not ask pickup about a draft";

interface Form {
  project: string;
  board?: BoardRead;
  editing?: { ref: string; title: string; body: string };
  onClose: () => void;
  onCreated?: (ref: string) => void;
  /** What it saves was refused: it stays drawn until it is closed, though it may not be saved any more. */
  onRefused?: () => void;
}

/** Opens only for a person the server lets do what it saves. One already open stays in the page if that
 *  changes, and is not drawn: what was typed is there when the server says yes again (#331). One whose save was refused
 *  is drawn still, with the server's sentence (#338). */
export function CardForm(form: Form) {
  const { project, editing } = form;
  const may = useMay(project, editing ? "card_edit" : "card_create", { card: editing?.ref }).state;
  const [opened, setOpened] = useState(may === "allowed");
  if (may === "allowed" && !opened) setOpened(true);
  const [refused, setRefused] = useState(false);
  const lost = opened && may === "refused" && !refused;
  useEffect(() => {
    if (lost) toast.warn("The form closed", "The server no longer lets you save it. What you typed is kept until you go somewhere else.");
  }, [lost]);
  const onRefused = () => {
    setRefused(true);
    form.onRefused?.();
  };
  return opened ? <TheForm {...form} saves={may === "allowed"} drawn={may === "allowed" || refused} onRefused={onRefused} /> : null;
}

function TheForm({ project, board, editing, onClose, onCreated, onRefused, saves, drawn }: Form & { saves: boolean; drawn: boolean }) {
  const offered = useOffers();
  const writes = useBoardWrites(project);
  // Refused, the draft is never sent to be checked: the form says nothing of pickup, and a card is
  // edited as written, since only the server's parser can say that fields hold all of it.
  const checks = useAllowed(project, "card_check");
  // The card as it was when the form opened: a later read of the board is not this form's to take
  // up, since it would overwrite what has been typed.
  const [opened, setOpened] = useState(editing);
  const client = useQueryClient();
  // The cards on the board when this draft was opened, by reference: a card that was already there
  // cannot be the one a lost save made. Null when the board had not been read, so none can be told
  // from a new one.
  const [onBoardThen] = useState(() => (Array.isArray(board?.cards) ? new Set(board.cards.map((c) => c.ref ?? "")) : null));
  // The board as it was read again after a create whose answer was lost, for that failure.
  const [reread, setReread] = useState<{ for: unknown; title: string; cards: BoardCard[] | null } | null>(null);
  // The title the last create was sent with: the cards that may be that save's carry it, not
  // whatever is being typed since.
  const sentTitle = useRef("");
  // Set when an edit was only partly applied: the server's sentence, shown until the next save.
  const [partial, setPartial] = useState("");
  const [title, setTitle] = useState(opened?.title ?? "");
  // An edit is read by the server's parser before it is shown in fields; until then it is only
  // being read, and nothing can be saved over a card that is not yet understood.
  const [reading, setReading] = useState(Boolean(opened));
  const [raw, setRaw] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  // The fields the card was opened as, when they hold all of it: a form left as it was saves the
  // body it opened with, byte for byte, and not one written again from the fields.
  const [held, setHeld] = useState<Draft | null>(null);
  const [text, setText] = useState(opened?.body ?? "");
  const [note, setNote] = useState("");
  const [switching, setSwitching] = useState(false);
  const [toQueue, setToQueue] = useState(false);
  const [verdict, setVerdict] = useState<{
    for: string;
    state: "ok" | "refused" | "unread";
    said: string;
    read?: number | null;
  } | null>(null);

  // Once for each card the form is opened on: an answer that changes later never reads over a draft.
  useEffect(() => {
    if (!opened || !reading || !drawn) return;
    let live = true;
    (checks ? readCard(project, opened.title, opened.body) : Promise.reject(new Error(NOT_ASKED)))
      .then(({ fields }) => {
        if (!live) return;
        const read = fields ? draftFrom(fields) : null;
        if (read && holds(read, opened.body)) {
          setDraft(read);
          setHeld(read);
        } else {
          setRaw(true);
          setNote(
            fields
              ? AS_WRITTEN
              : "The server did not say how it reads this card, so it is edited as written.",
          );
        }
      })
      .catch((e: unknown) => {
        if (!live) return;
        setRaw(true);
        setNote(
          `The card could not be read into fields (${said(e)}), so it is edited as written.`,
        );
      })
      .finally(() => live && setReading(false));
    return () => {
      live = false;
    };
  }, [project, opened, reading, checks, drawn]);

  // The project's own two columns, by the names the server gives. With no backlog the card is
  // opened with no column named, and the server files it where a card nobody queued goes.
  const queue = queueOf(board);
  const backlog = board?.backlog_column ?? null;
  const queued = toQueue && queue !== null;

  const untouched =
    opened !== undefined &&
    (raw ? text === opened.body : held !== null && sameDraft(draft, held));
  const body =
    reading || untouched ? (opened?.body ?? "") : raw ? text : compose(draft);
  const draftKey = `${title}\u0000${body}`;
  const empty = !title.trim() && !body.trim();
  // The verdict shown is the one for the draft on screen; anything older is still being asked.
  const gate = empty
    ? { state: "idle" as const, said: "" }
    : verdict?.for === draftKey
      ? verdict
      : { state: "checking" as const, said: "" };

  useEffect(() => {
    if (empty || !checks || !drawn) return;
    const id = window.setTimeout(() => {
      readCard(project, title, body)
        .then(({ refusal, fields }) =>
          setVerdict({
            for: draftKey,
            state: refusal ? "refused" : "ok",
            said: refusal,
            read: fields?.criteria?.length ?? null,
          }),
        )
        .catch((e: Error) =>
          setVerdict({ for: draftKey, state: "unread", said: e.message }),
        );
    }, 350);
    return () => window.clearTimeout(id);
  }, [project, title, body, draftKey, empty, checks, drawn]);

  // An edit applied in part leaves the form showing what was typed, not what the card is: read the
  // card again and take the server's state as the form's own.
  const reload = async (ref: string, sentence: string) => {
    setPartial(sentence);
    try {
      const card = (await client.fetchQuery({ ...q.board(project, ref), staleTime: 0 })).card;
      if (!card || card.readable === false || typeof card.body !== "string") {
        setPartial(`${sentence} The card could not be read again, so the form still shows what you typed, which may not be the card as it is now.`);
        return;
      }
      const next = { ref, title: typeof card.title === "string" ? card.title : title, body: card.body };
      setTitle(next.title);
      setText(next.body);
      setRaw(false);
      setHeld(null);
      setDraft(EMPTY);
      setNote("");
      setReading(true);
      setOpened(next);
      setPartial(`${sentence} The form now shows the card as it is; what you typed was replaced.`);
    } catch (e) {
      setPartial(`${sentence} The card could not be read again (${said(e)}), so the form still shows what you typed, which may not be the card as it is now.`);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || reading || !saves) return;
    setPartial("");
    if (editing)
      writes.edit.mutate(
        { issue: editing.ref, title: title.trim(), body },
        {
          onSuccess: onClose,
          onError: (err) => (isPartial(err) ? void reload(editing.ref, said(err)) : onRefused?.()),
        },
      );
    else {
      sentTitle.current = title.trim();
      writes.create.mutate(
        { title: title.trim(), body, column: queued ? queue : (backlog ?? "") },
        {
          // What a retry answers with, other than another lost answer, ends what was offered.
          onError: (err) => (isUnconfirmed(err) || setReread(null), onRefused?.()),
          onSuccess: (out) => {
            const ref = createdRef(out);
            if (ref && onCreated) onCreated(ref);
            else onClose();
          },
        },
      );
    }
  };

  // A create whose answer was lost may have landed: the draft stays as it is, the board is read
  // again (bounded), and the cards that were not on it when the draft was opened are offered, so that
  // saving again is a choice and not a duplicate by accident. A match is a choice, never proof.
  const lostCreate = isUnconfirmed(writes.create.error) ? writes.create.error : null;
  useEffect(() => {
    if (!lostCreate) return;
    let live = true;
    let timer = 0;
    const bound = new Promise<never>((_, no) => {
      timer = window.setTimeout(() => no(new Error("the read took too long")), READ_AGAIN_MS);
    });
    Promise.race([client.fetchQuery({ ...q.board(project), staleTime: 0 }), bound]).then(
      (read) => live && setReread({ for: lostCreate, title: sentTitle.current, cards: Array.isArray(read.cards) ? read.cards : null }),
      // Unread is not empty: a board that could not be read again says nothing about matches.
      () => live && setReread({ for: lostCreate, title: sentTitle.current, cards: null }),
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [lostCreate, project, client]);
  // The answer to a retry on its way keeps what was offered, drawn as it was, but not to be opened.
  const retrying = writes.create.isPending && reread !== null;
  const rereading = lostCreate !== null && reread?.for !== lostCreate;
  const checkedAfter = onBoardThen !== null && reread?.cards != null;
  const fresh =
    !rereading && checkedAfter
      ? (reread?.cards ?? []).filter((c) => c.title?.trim() === reread?.title && !onBoardThen.has(c.ref ?? ""))
      : [];
  const openOffered = (ref: string) => (onCreated ? onCreated(ref) : onClose());

  // A lost edit lists no cards: an edit cannot make a duplicate, so another card of the same title says nothing
  // about whether it landed. As the core's page does, it only asks to check the board before saving again.
  const lost = isUnconfirmed(writes.edit.error);
  const unsaved = writes.create.error ?? writes.edit.error;

  const set = (k: keyof Draft, v: string) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const toMarkdown = () => {
    setText(body);
    setRaw(true);
    setNote("");
  };
  // Back to fields only when they can hold the whole text, as the server reads it: otherwise the
  // text stays as written, and says why, rather than losing part of it to the switch.
  const toSections = async () => {
    setSwitching(true);
    setNote("");
    try {
      const { fields } = await readCard(project, title, text);
      const read = fields ? draftFrom(fields) : null;
      if (read && holds(read, text)) {
        setDraft(read);
        setRaw(false);
        if (opened && text === opened.body) setHeld(read);
      } else {
        setNote(
          fields
            ? AS_WRITTEN
            : "The server did not say how it reads this text, so it stays as written.",
        );
      }
    } catch (e) {
      setNote(
        `The text could not be read into fields (${said(e)}), so it stays as written.`,
      );
    } finally {
      setSwitching(false);
    }
  };

  if (!drawn) return null;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      variant="drawer"
      title={editing ? `Edit #${editing.ref}` : "New card"}
    >
      <form className={s.form} onSubmit={save}>
        <label className={f.field}>
          <span className={f.label}>Title</span>
          <input
            className={f.input}
            data-opens-here=""
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Export the week's reconciled lines"
            required
          />
        </label>

        <div className={s.modeRow}>
          <span className={f.label}>Description</span>
          {(!raw || checks) && (
            <button
              type="button"
              className={s.link}
              disabled={reading || switching}
              onClick={() => (raw ? void toSections() : toMarkdown())}
            >
              {raw ? "Write it in sections" : "Write it as markdown"}
            </button>
          )}
        </div>

        {reading ? (
          <div role="status" aria-live="polite">
            <p className={f.hint}>Reading the card the way pickup reads it…</p>
            <Skeleton w="100%" h={120} />
          </div>
        ) : raw ? (
          <>
            <textarea
              className={f.textarea}
              rows={14}
              value={text}
              readOnly={switching}
              aria-label="Description, as written"
              onChange={(e) => setText(e.target.value)}
            />
            {note && (
              <p className={f.hint} role="status">
                {note}
              </p>
            )}
          </>
        ) : (
          <>
            <label className={f.field}>
              <span className={f.label}>
                Objective — what should be true afterwards
              </span>
              <textarea
                className={f.textarea}
                rows={2}
                value={draft.objective}
                onChange={(e) => set("objective", e.target.value)}
              />
            </label>
            <label className={f.field}>
              <span className={f.label}>Context (optional)</span>
              <textarea
                className={f.textarea}
                rows={2}
                value={draft.context}
                onChange={(e) => set("context", e.target.value)}
              />
            </label>
            <fieldset className={s.criteria}>
              <legend className={f.label}>
                Acceptance criteria — how anyone would know it is done
              </legend>
              {draft.criteria.map((c, i) => (
                <div key={i} className={s.criterion}>
                  <textarea
                    className={f.textarea}
                    value={c}
                    rows={Math.max(1, c.split("\n").length)}
                    aria-label={`Criterion ${i + 1}`}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        criteria: d.criteria.map((x, j) =>
                          j === i ? e.target.value : x,
                        ),
                      }))
                    }
                    placeholder={
                      i === 0 ? "a CSV with one row per reconciled line" : ""
                    }
                  />
                  {draft.criteria.length > 1 && (
                    <button
                      type="button"
                      className={s.remove}
                      aria-label={`Remove criterion ${i + 1}`}
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          criteria: d.criteria.filter((_, j) => j !== i),
                        }))
                      }
                    >
                      <Icon name="close" size={12} />
                    </button>
                  )}
                </div>
              ))}
              <div className={s.addRow}>
                <button
                  type="button"
                  className={s.link}
                  onClick={() =>
                    setDraft((d) => ({ ...d, criteria: [...d.criteria, ""] }))
                  }
                >
                  Add a criterion
                </button>
                <button
                  type="button"
                  className={s.link}
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      criteria: [...d.criteria, SCENARIO],
                    }))
                  }
                >
                  Add a scenario
                </button>
              </div>
              <p className={f.hint}>
                One promise per row. A scenario is one criterion: its Given,
                When and Then stay together, and reach the agent and the
                reviewer as one.
              </p>
            </fieldset>
            <div className={f.pair}>
              <label className={f.field}>
                <span className={f.label}>In scope</span>
                <textarea
                  className={f.textarea}
                  rows={2}
                  value={draft.inScope}
                  onChange={(e) => set("inScope", e.target.value)}
                />
              </label>
              <label className={f.field}>
                <span className={f.label}>Out of scope</span>
                <textarea
                  className={f.textarea}
                  rows={2}
                  value={draft.outScope}
                  onChange={(e) => set("outScope", e.target.value)}
                />
              </label>
            </div>
            <p className={f.hint}>
              One item per line; each is saved as a list item, which is what
              pickup reads.
            </p>
          </>
        )}

        {checks && (
          <div
            className={s.gate}
            data-state={gate.state}
            role="status"
            aria-live="polite"
          >
            {gate.state === "idle" &&
              "Pickup's verdict on this card appears here as you write."}
            {gate.state === "checking" &&
              "Asking pickup what it would make of this card…"}
            {gate.state === "ok" && (
              <>
                <Icon name="check" size={14} /> Pickup would take this card{typeof gate.read === "number" && ` — ${gate.read} ${gate.read === 1 ? "criterion" : "criteria"} read`}.
              </>
            )}
            {gate.state === "refused" && (
              <>
                <Icon name="alert" size={14} /> Pickup would refuse it:{" "}
                {offered.said(gate.said)}. It can still be saved{" "}
                {backlog ? `in ${backlog}` : "without queueing it"}.
              </>
            )}
            {gate.state === "unread" &&
              `Pickup could not be asked — ${gate.said}`}
          </div>
        )}

        {!editing && (
          <fieldset className={s.where}>
            <legend className={f.label}>Put it in</legend>
            <label className={f.seg} data-on={!queued}>
              <input
                type="radio"
                name="column"
                checked={!queued}
                onChange={() => setToQueue(false)}
              />
              <span>not queued yet</span>
              {backlog && <b>{backlog}</b>}
            </label>
            {queue && (
              <label className={f.seg} data-on={queued}>
                <input
                  type="radio"
                  name="column"
                  checked={queued}
                  onChange={() => setToQueue(true)}
                />
                <span>the queue — pickup takes it</span>
                <b>{queue}</b>
              </label>
            )}
          </fieldset>
        )}

        {partial && (
          <div role="alert" className={s.gate} data-state="refused">
            <p>
              <Icon name="alert" size={14} /> The edit was partly applied. {partial}
            </p>
          </div>
        )}

        {(lost || lostCreate !== null || retrying) && (
          <div role="alert" className={s.gate} data-state="refused">
            <p>
              <Icon name="alert" size={14} /> Save unconfirmed — the answer was
              lost, so the card may or may not have been saved. Your draft is
              kept.
            </p>
            {lost ? (
              <p>Check the board before saving again.</p>
            ) : rereading ? (
              <p role="status">Reading the board again…</p>
            ) : onBoardThen === null ? (
              <p>
                The board had not been read when this form was opened, so a new card cannot be told from one that was
                already there. Look before saving again.
              </p>
            ) : !checkedAfter ? (
              <p>
                The board could not be read again, so look before saving again.
              </p>
            ) : fresh.length > 0 ? (
              <>
                <p>
                  These cards have this title and were not on the board when you opened this form. One may be the card
                  just saved, or may not be yours:
                </p>
                <ul>
                  {fresh.map((c) => (
                    <li key={c.ref}>
                      #{c.ref}
                      {c.column ? ` — ${c.column}` : ""}{" "}
                      <button type="button" className={s.link} disabled={retrying} onClick={() => openOffered(c.ref ?? "")}>
                        Open #{c.ref}
                      </button>
                    </li>
                  ))}
                </ul>
                <p>Opening one closes this draft; or keep editing.</p>
              </>
            ) : (
              <p>No new card with this title has appeared on the board since this form was opened.</p>
            )}
          </div>
        )}
        <Refused error={isPartial(unsaved) || isUnconfirmed(unsaved) ? null : unsaved} />
        <DialogActions>
          <Button tier="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            tier="primary"
            type="submit"
            disabled={!title.trim() || reading || !saves}
            busy={writes.create.isPending || writes.edit.isPending}
          >
            {editing ? "Save" : queued ? "Create and queue" : "Create card"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
