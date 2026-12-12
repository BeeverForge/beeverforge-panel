// What a person answering a parked decision is told before choosing: the context the asking agent
// gave and the tech lead's take, once it arrives (#77). One piece, drawn the same on the red plate,
// in the Needs you column, on a line's page and in a card's drawer. Each option's consequence is
// drawn as text beside its own button (`Answers`). A strip keeps its answers on one row, so there
// this piece is folded behind a summary and lists each consequence too. A summary opens with a tap
// or a key, and no fact needs a hover. Every word is the server's. This decides nothing.
import { useState } from "react";
import type { Decision, EngineJob, InboxItem } from "../../api/types";
import { Icon } from "../../ui/Icon";
import { adviceOf, decisionOf, foldOf } from "./decision";
import type { Ground } from "./gate";
import s from "./decisionFacts.module.css";

interface Props {
  need?: InboxItem;
  job?: EngineJob;
  ground?: Ground;
  /** On a strip: behind a summary, with each option's consequence listed. */
  folded?: boolean;
}

export function DecisionFacts({ need, job, ground = "page", folded = false }: Props) {
  const d = decisionOf(need, job);
  if (!d) return null;
  const context = d.context?.trim() ?? "";
  const explained = (d.options ?? []).filter((o) => o.consequence?.trim());
  const body = (
    <>
      {context && <Context text={context} />}
      <Take d={d} />
      {folded && explained.length > 0 && (
        <dl className={s.consequences} aria-label="What each answer does">
          {explained.map((o) => (
            <div key={o.key}>
              <dt>
                {o.key} · {o.label}
              </dt>
              <dd>{o.consequence!.trim()}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
  if (folded)
    return (
      <details className={s.facts} data-ground={ground} data-folded>
        <summary>Why it asks, and what each answer does</summary>
        <div className={s.body}>{body}</div>
      </details>
    );
  return (
    <div className={`${s.facts} ${s.body}`} data-ground={ground}>
      {body}
    </div>
  );
}

/** The asking agent's background, whole or folded at a word with a button for the rest. */
function Context({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const fold = foldOf(text);
  return (
    <p className={s.context} data-context>
      {fold && !open ? `${fold}…` : text}
      {fold && (
        <>
          {" "}
          <button type="button" className={s.more} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Show less" : "Show the whole context"}
          </button>
        </>
      )}
    </p>
  );
}

/** The tech lead's take, each part only when it was sent. Before the take arrives, a sentence says
 *  it has not, so a person can choose to wait for it. The core cannot tell this page whether it
 *  ever will, so the sentence does not promise it. */
function Take({ d }: { d: Decision }) {
  const a = adviceOf(d);
  if (!a)
    return (
      <p className={s.take} data-pending>
        The tech lead's take has not arrived; it shows here if it does.
      </p>
    );
  const rec = a.recommend?.trim() ?? "";
  // The key is matched as the core matches it (`DecisionRequest.option`): trimmed, in any case.
  const option = rec ? d.options?.find((o) => o.key.trim().toLowerCase() === rec.toLowerCase()) : undefined;
  return (
    <div className={s.take} role="group" aria-label="The tech lead's take">
      <p>
        <b>Tech lead</b>
        {a.summary?.trim() ? ` — ${a.summary.trim()}` : ""}
      </p>
      {rec ? (
        <p>
          Recommends <b>{option ? `${option.key} · ${option.label}` : rec}</b>
          {a.rationale?.trim() ? ` — ${a.rationale.trim()}` : ""}
        </p>
      ) : (
        a.rationale?.trim() && <p>{a.rationale.trim()}</p>
      )}
      {a.watch_outs?.trim() && (
        <p className={s.watch}>
          <Icon name="alert" size={12} />
          <span>Watch out: {a.watch_outs.trim()}</span>
        </p>
      )}
    </div>
  );
}
