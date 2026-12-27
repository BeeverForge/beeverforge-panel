// The line's stations drawn large: the same marks as the cabinet — a tick and its time for what
// passed, the gold card for where the job is, red when it waits on a person, an empty slot ahead.
import { useEffect, useRef, useState } from "react";
import { useWords, type Station } from "../../api/words";
import type { Position } from "../../live/pipeline";
import { duration, short, useNow } from "../../live/clock";
import { Icon } from "../../ui/Icon";
import s from "./line.module.css";

export function StationStrip({
  stations,
  position,
  times,
  singleAgent,
}: {
  stations: Station[];
  position: Position | undefined;
  times: Map<number, { from: number; to: number | null }>;
  singleAgent: boolean;
}) {
  const now = useNow();
  const words = useWords();
  const strip = useRef<HTMLOListElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = strip.current;
    if (!el || typeof ResizeObserver !== "function") return;
    const seen = new ResizeObserver(() => setScrolls(el.scrollWidth > el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  // Where the stations do not all fit, the strip opens on the one the card is at, and follows it when
  // the card moves. Only the strip scrolls, never the page.
  const at = position?.at;
  useEffect(() => {
    const el = strip.current;
    const here = el?.querySelector("[data-at]");
    if (!scrolls || !el || !here) return;
    const box = el.getBoundingClientRect();
    const card = here.getBoundingClientRect();
    el.scrollLeft += card.left + card.width / 2 - (box.left + box.width / 2);
  }, [at, scrolls]);
  return (
    // Focusable only while it scrolls, so a keyboard can reach the stations out of sight.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <ol ref={strip} className={s.strip} aria-label="Stations" tabIndex={scrolls ? 0 : undefined}>
      {words.stations.map((st) => {
        if (st.twoStageOnly && singleAgent) return null;
        const idx = stations.findIndex((x) => x.key === st.key);
        const t = times.get(idx);
        const state =
          !position || idx > position.at
            ? "ahead"
            : idx < position.at
              ? "passed"
              : position.mode === "held"
                ? "held"
                : position.mode === "stopped"
                  ? "failed"
                  : "here";
        // Only the card's own station runs on. A passed one whose end the log does not say has no time.
        const end = t?.to ?? (state === "passed" ? null : now);
        const took = t && end !== null ? end - t.from : null;
        return (
          <li key={st.key} className={s.station} data-state={state} data-at={(position && idx === position.at) || undefined} title={st.what} aria-current={state === "here" || state === "held" ? "step" : undefined}>
            <span className={s.mark}>
              {state === "passed" ? <Icon name="check" size={12} strokeWidth={2.2} /> : state === "held" ? <Icon name="pause" size={12} strokeWidth={2.2} /> : null}
            </span>
            <span className={s.stLabel}>{st.label}</span>
            <span className={s.stTime}>{state === "ahead" ? "" : state === "passed" ? duration(took) : short(took)}</span>
          </li>
        );
      })}
    </ol>
  );
}
