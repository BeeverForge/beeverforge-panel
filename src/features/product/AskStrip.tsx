// The ask, printed on the reply that asked (#225, decision 3): the floor's ask strip, in the
// conversation. Card stock under a red band, its notch pointing up at the message. Once answered it
// keeps the server's sentence, under a band that says what the answer came to.
import { useEffect, useRef } from "react";
import type { Outcome, Staged } from "../../live/productSocket";
import { Button } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { Markdown } from "../../ui/Markdown";
import s from "./askStrip.module.css";

/** The word over the server's sentence, where the sentence alone does not say it was not done. */
const WORD: Partial<Record<Outcome, string>> = { refused: "Refused", unknown: "Not confirmed" };
const MARK: Record<Outcome, IconName> = { recorded: "check", declined: "close", refused: "alert", unknown: "alert" };

export interface Ask {
  /** What waits: its two buttons, in the server's words. */
  staged?: Staged;
  /** What the server said beside them, or the title of what it would write down. */
  about?: string;
  /** The answer is on its way: the button that was pressed. */
  sending?: string;
  /** What the last answer came to. */
  said?: { outcome: Outcome; text: string; pressed: string; when: string };
}

export function AskStrip({
  ask,
  notch,
  onAnswer,
  onWaiting,
}: {
  ask: Ask;
  /** Whether it is on the reply that asked, and points at it. */
  notch: boolean;
  /** None for somebody who may not answer (#335): what is asked is theirs to read, with no button and not
   *  as waiting for them. */
  onAnswer?: (yes: boolean) => void;
  /** Told of the strip while it waits, and of none once it does not. The same function at each render. */
  onWaiting?: (strip: HTMLElement | null) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const { staged, sending, said } = ask;
  const waits = Boolean(staged && !sending);
  const waitsFor = onAnswer ? "Waiting for your answer" : "Waiting for an answer";
  useEffect(() => {
    if (!waits) return;
    onWaiting?.(strip.current);
    return () => onWaiting?.(null);
  }, [waits, onWaiting]);
  // The answer takes the button away: the focus stays on the strip, which goes on to say what it came to.
  const answer = (yes: boolean) => {
    strip.current?.focus({ preventScroll: true });
    onAnswer?.(yes);
  };
  return (
    <div
      ref={strip}
      className={s.strip}
      data-state={waits || sending ? "waiting" : said?.outcome}
      data-notch={notch || undefined}
      role="group"
      aria-label={waits ? waitsFor : "Your answer"}
      tabIndex={-1}
    >
      {said && !sending && (
        <div className={s.said}>
          <Icon name={MARK[said.outcome]} size={14} />
          <div>
            {WORD[said.outcome] && <b>{WORD[said.outcome]}</b>}
            <Markdown compact>{said.text}</Markdown>
            <small>
              Your answer: {said.pressed} · {said.when}
            </small>
          </div>
        </div>
      )}
      {sending && (
        <p className={s.what}>
          Your answer: {sending}
          <small>sending…</small>
        </p>
      )}
      {waits && staged && (
        <div className={s.row}>
          <p className={s.what}>
            <b>{waitsFor}</b>
            {ask.about && <span>{ask.about}</span>}
          </p>
          {onAnswer && (
            <div className={s.btns}>
              <Button tier="primary" size="sm" onClick={() => answer(true)}>
                {staged.approve}
              </Button>
              <Button size="sm" onClick={() => answer(false)}>
                {staged.reject}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
