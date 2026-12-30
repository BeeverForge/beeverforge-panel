// A question asked where the thing is, never in the browser's own box, which stops the whole page and
// is drawn outside the theme (#316). It says what follows, and it stays until it is answered or
// withdrawn: unlike a bare armed button it does not disarm by itself, because it carries a sentence
// to read (DESIGN.md, "Confirm inline").
import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Refused } from "../../app/Refused";
import { Button } from "../../ui/Button";
import { holdInView } from "../../ui/holdInView";
import { focusLost } from "../../ui/returnFocus";
import s from "./product.module.css";

export function AskInPlace({
  question,
  children,
  yes,
  no = "Cancel",
  ends = false,
  ready = true,
  may = true,
  refusal,
  busy,
  onYes,
  onNo,
}: {
  question: string;
  /** What follows from the yes, and the fields it needs. */
  children: ReactNode;
  yes: string;
  no?: string;
  /** The yes ends something: its button is armed coral, never the primary one. */
  ends?: boolean;
  /** Whether what the yes needs has been given. */
  ready?: boolean;
  /** False once it is not the person's to do: only a question that was refused is still drawn then. */
  may?: boolean;
  /** What its last yes was refused with, said until it is asked again or closed. */
  refusal?: unknown;
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const opened = useRef(false);
  // The focus goes to what the person does next, the first field or else the yes: as the question
  // opens, and again when a refusal gives back the button that was disabled under it. Before `Refused`
  // looks for a lost one: it takes the focus only once that button is off for good.
  useLayoutEffect(() => {
    if (busy || (opened.current && !focusLost())) return;
    const opens = !opened.current;
    opened.current = true;
    form.current?.querySelector<HTMLElement>('input, button[type="submit"]')?.focus();
    // The focus brings its field into view and no more: asked on a row low in the list, the question had its
    // yes under the edge (#318).
    if (opens) form.current?.scrollIntoView?.({ block: "nearest" });
  }, [busy]);
  // And it stays there while the rest of its sheet lands around it: a read drawn above it pushed it out again.
  useLayoutEffect(() => (form.current ? holdInView(form.current) : undefined), []);
  const onKeyDown = (e: KeyboardEvent) => {
    // The key that asked, still held down, does not answer as well.
    if (e.key === "Enter" && e.repeat) e.preventDefault();
    if (e.key !== "Escape") return;
    // Escape withdraws the question, and nothing else: the panel or the drawer around it stays open.
    e.preventDefault();
    if (!busy) onNo();
  };
  return (
    <div role="presentation" onKeyDown={onKeyDown}>
      <form
        ref={form}
        role="group"
        className={s.ask}
        aria-labelledby={id}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && may && !busy) onYes();
        }}
      >
        <b id={id}>{question}</b>
        {children}
        <Refused error={busy ? null : refusal} />
        <div className={s.confirmRow}>
          <Button size="sm" type="submit" tier={ends ? "plain" : "primary"} className={ends ? s.armed : undefined} busy={busy} disabled={!ready || !may}>
            {yes}
          </Button>
          {/* Once the answer is on its way there is nothing left to withdraw. */}
          <Button size="sm" tier="quiet" disabled={busy} onClick={onNo}>
            {no}
          </Button>
        </div>
      </form>
    </div>
  );
}
