// What the role answered, drawn as it was written, and cut where it is long (#225, decision 6).
import { useId, useMemo } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../ui/Button";
import { Markdown } from "../../ui/Markdown";
import { cutAnswer } from "./longAnswer";
import s from "./product.module.css";

export function Answer({ text, open, onOpen, onMoved }: { text: string; open: boolean; onOpen: (open: boolean) => void; /** The answer took more or less room; `by` is how far its button went. */ onMoved: (by: number) => void }) {
  const cut = useMemo(() => cutAnswer(text), [text]);
  const id = useId();
  return (
    <div className={s.said} id={id}>
      {/* A line break inside a paragraph is one the role wrote, and is drawn as one. */}
      <Markdown breaks>{cut && !open ? cut.head : text}</Markdown>
      {cut && (
        <div className={s.more}>
          {/* One button, whichever way it goes: the focus stays on it, and what it opened is above it. */}
          <Button
            tier="quiet"
            size="sm"
            icon={open ? "arrowUp" : "chevronDown"}
            aria-expanded={open}
            aria-controls={id}
            aria-describedby={open ? undefined : `${id}-left`}
            onClick={(e) => {
              const button = e.currentTarget;
              const was = button.getBoundingClientRect().top;
              flushSync(() => onOpen(!open));
              // Opened, the rest begins where the button was, and the page stays where it is. Closed, the
              // answer goes from above the button, which is kept under the person's hand.
              onMoved(open ? button.getBoundingClientRect().top - was : 0);
            }}
          >
            {open ? "Show less" : "Read the rest of the answer"}
          </Button>
          {!open && <span id={`${id}-left`}>about {cut.left} more words</span>}
        </div>
      )}
    </div>
  );
}
