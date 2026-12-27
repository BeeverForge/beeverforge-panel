// Why a control that is drawn does nothing (#329, #332). `disabled` would take it out of the tab order,
// and its reason with it, so it is `aria-disabled` instead: Tab reaches it, a screen reader reads the
// reason as its description, and the reason opens beside it on focus, under a pointer, and when it is
// pressed, which is all that a finger can do. Escape, or leaving it, closes it again.
//
// The reason is a popover, so it is drawn over everything (a dialog as well) and no row that clips its
// content cuts it, and it needs no library in the JavaScript every page loads first.
import { useEffect, useId, useRef, type FocusEvent, type MouseEvent, type PointerEvent } from "react";
import s from "./ui.module.css";

/** Between the control and its reason, and between the reason and the edge of the window. */
const GAP = 6;
const EDGE = 12;
/** How long the reason waits for a pointer on its way from the control to it. */
const CROSSING_MS = 150;

/** Under its control, or over it where the window ends first. */
function place(el: HTMLElement, control: HTMLElement) {
  const at = control.getBoundingClientRect();
  const size = el.getBoundingClientRect();
  const under = at.bottom + GAP;
  el.style.left = `${Math.max(EDGE, Math.min(at.left, window.innerWidth - size.width - EDGE))}px`;
  el.style.top = `${under + size.height + EDGE <= window.innerHeight ? under : Math.max(EDGE, at.top - GAP - size.height)}px`;
}

/** `props` go on the control, last, and `said` beside it. With no reason there is neither. */
export function useReason(why: string | undefined) {
  const id = useId();
  const bubble = useRef<HTMLSpanElement>(null);
  const open = useRef<{ control: HTMLElement; listening: AbortController }>(null);
  const leaving = useRef(0);

  const hide = () => {
    window.clearTimeout(leaving.current);
    open.current?.listening.abort();
    open.current = null;
    bubble.current?.togglePopover?.(false);
  };
  const show = (control: HTMLElement) => {
    window.clearTimeout(leaving.current);
    if (open.current || !bubble.current) return;
    const el = bubble.current;
    el.togglePopover?.(true);
    const follow = () => place(el, control);
    follow();
    const listening = new AbortController();
    open.current = { control, listening };
    const { signal } = listening;
    // Tab scrolls to what it reaches once it has the focus, so the reason follows its control.
    window.addEventListener("scroll", follow, { capture: true, passive: true, signal });
    window.addEventListener("resize", follow, { signal });
    window.addEventListener("keydown", (e) => e.key === "Escape" && hide(), { signal });
    window.addEventListener("pointerdown", (e) => !control.contains(e.target as Node) && !el.contains(e.target as Node) && hide(), { capture: true, signal });
  };
  const leave = () => {
    window.clearTimeout(leaving.current);
    leaving.current = window.setTimeout(hide, CROSSING_MS);
  };
  // The reason went with the control, or with what the person may now do.
  const none = why === undefined;
  useEffect(
    () => () => {
      window.clearTimeout(leaving.current);
      open.current?.listening.abort();
      open.current = null;
    },
    [none],
  );
  // Another reason while one is open, as when the server answers, stays open and has its own size.
  useEffect(() => {
    if (open.current && bubble.current) place(bubble.current, open.current.control);
  }, [why]);

  if (why === undefined) return { props: {}, said: null };
  return {
    props: {
      "aria-disabled": true,
      "aria-describedby": id,
      onClick: (e: MouseEvent<HTMLElement>) => {
        // One that sends a form sends nothing either.
        e.preventDefault();
        show(e.currentTarget);
      },
      onFocus: (e: FocusEvent<HTMLElement>) => show(e.currentTarget),
      onBlur: hide,
      onPointerEnter: (e: PointerEvent<HTMLElement>) => show(e.currentTarget),
      onPointerLeave: (e: PointerEvent<HTMLElement>) => e.currentTarget !== document.activeElement && leave(),
    },
    said: (
      <span ref={bubble} id={id} role="tooltip" popover="manual" className={s.reason} onPointerEnter={() => window.clearTimeout(leaving.current)} onPointerLeave={leave}>
        {why}
      </span>
    ),
  };
}
