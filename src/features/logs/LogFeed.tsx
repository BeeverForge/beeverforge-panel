// One rendering of a run's log, live or finished, so the log of a finished run is the log the
// operator watched while it ran. Long logs are virtualised; the view follows new lines until the
// reader scrolls up, and says so.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { JournalEvent } from "../../api/types";
import { safeHref } from "../../ui/safeHref";
import s from "./log.module.css";

// Every kind of line the contract lists: a kind the core adds fails the typecheck until it is named.
const LABEL: Record<NonNullable<JournalEvent["kind"]>, string> = {
  state: "Station",
  agent_action: "Agent",
  validation: "Gate",
  review: "Review",
  pr: "PR",
  note: "Note",
  warning: "Warning",
  error: "Error",
};

const PR_LINK_UNREADABLE = "the pull request's link could not be read, so it cannot be opened from here";

const time = (ts?: string) => (ts ? new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "");

function labelOf(e: JournalEvent): string {
  // A newer core may write a kind this build has no name for: it is shown as written.
  const named = e.kind ? (LABEL[e.kind] ?? e.kind) : "";
  return e.kind === "agent_action" && e.data?.role ? String(e.data.role).replace(/^./, (c) => c.toUpperCase()) : named;
}

/** What a line shows as text: its kind as displayed, and its message as displayed (a state without underscores). */
export function shownText(e: JournalEvent): string {
  const msg = e.message ?? "";
  return `${labelOf(e)} ${e.kind === "state" ? msg.replaceAll("_", " ") : msg}`;
}

/** The lines a search finds: the term, typed as displayed, in the kind or the message. */
export function findIn(events: JournalEvent[], find?: string): JournalEvent[] {
  const term = (find ?? "").trim().toLowerCase();
  return term ? events.filter((e) => shownText(e).toLowerCase().includes(term)) : events;
}

export function Line({ e, find }: { e: JournalEvent; find?: string }) {
  const label = labelOf(e);
  const msg = e.message ?? "";
  // A pull request's line links to it only at a web address; at any other it stays the line's text
  // and says why it is not a link (#228).
  const pr = e.kind === "pr" ? safeHref(e.data?.url) : null;
  const body =
    e.kind === "state" ? (
      <b>{msg.replaceAll("_", " ")}</b>
    ) : pr ? (
      <a href={pr}>{msg}</a>
    ) : e.kind === "pr" && e.data?.url ? (
      <>
        {highlight(msg, find)}
        <span className={s.cost}> — {PR_LINK_UNREADABLE}</span>
      </>
    ) : (
      highlight(msg, find)
    );
  return (
    <div className={s.line} data-kind={e.kind}>
      <time className={s.time}>{time(e.ts)}</time>
      <span className={s.kind}>{label}</span>
      <span className={s.msg}>
        {body}
        {typeof e.data?.cost_usd === "number" && <span className={s.cost}> ${e.data.cost_usd.toFixed(2)}</span>}
        {e.kind === "review" && e.data?.detail?.length ? (
          <ul className={s.findings}>
            {e.data.detail.map((f, i) => (
              <li key={i} data-sev={f.severity}>
                <b>{f.severity}</b> {f.description}
                {f.file && <code> {f.file}{f.line ? `:${f.line}` : ""}</code>}
              </li>
            ))}
          </ul>
        ) : null}
      </span>
    </div>
  );
}

function highlight(text: string, find?: string) {
  const term = find?.trim();
  if (!term) return text;
  const i = text.toLowerCase().indexOf(term.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  );
}

interface Props {
  events: JournalEvent[];
  /** Follow new lines (a live run). */
  follow?: boolean;
  find?: string;
  height?: number | string;
  empty?: React.ReactNode;
  label: string;
}

export function LogFeed({ events, follow = false, find, height = 360, empty, label }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(true);
  const shown = findIn(events, find);
  // TanStack Virtual returns functions the React Compiler cannot memoise; this component opts out.
  // eslint-disable-next-line react-hooks/incompatible-library
  const v = useVirtualizer({
    count: shown.length,
    getScrollElement: () => box.current,
    estimateSize: () => 24,
    overscan: 12,
  });

  useLayoutEffect(() => {
    if (follow && pinned && shown.length) v.scrollToIndex(shown.length - 1, { align: "end" });
  }, [follow, pinned, shown.length, v]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onScroll = () => setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  if (!shown.length) return <div className={s.empty}>{find?.trim() && events.length ? "No line matches." : (empty ?? "No lines yet.")}</div>;

  return (
    <div className={s.wrap}>
      {/* A scrolling region a keyboard user must be able to reach and scroll (WCAG 2.1.1). */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div ref={box} className={s.feed} style={{ height }} role="log" aria-label={label} aria-live={follow ? "polite" : undefined} tabIndex={0}>
        <div style={{ height: v.getTotalSize(), position: "relative" }}>
          {v.getVirtualItems().map((item) => (
            <div
              key={item.key}
              data-index={item.index}
              ref={v.measureElement}
              style={{ position: "absolute", top: 0, left: 0, right: 0, transform: `translateY(${item.start}px)` }}
            >
              <Line e={shown[item.index]!} find={find} />
            </div>
          ))}
        </div>
      </div>
      {follow && !pinned && (
        <button type="button" className={s.jump} onClick={() => { setPinned(true); v.scrollToIndex(shown.length - 1, { align: "end" }); }}>
          Jump to the newest line
        </button>
      )}
    </div>
  );
}
