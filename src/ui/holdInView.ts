// Keeps a thing where the person sees it while what is around it in its list changes.
//
// WHAT LANDS ABOVE A THING PUSHES IT DOWN, AND NOTHING SCROLLS, so nothing done as it opens can prevent it: a
// question asked just after its sheet was whole in view, and went under the edge as the next read was drawn above
// the list. The browser holds a place by itself only in a list that is scrolled, never in one at its top, and Safari
// did not before its version 27.

/** Where a thing is in what its list holds, wherever that is scrolled to; the list's own height, its scroll, and where on
 *  the screen it starts. */
interface Place {
  top: number;
  height: number;
  room: number;
  scroll: number;
  starts: number;
}
const seen = (p: Place) => p.top + p.height > p.scroll && p.top < p.scroll + p.room;
const whole = (p: Place) => p.top >= p.scroll - 1 && p.top + p.height <= p.scroll + p.room + 1;

/** How far down the list's upper edge went, its lower one still where it was: what is above the list took from its room, as a
 *  phone's bar does when the person's role lands in it. A list that moved whole, as with the page, is not followed. */
function pushed(from: Place, to: Place) {
  const by = to.starts - from.starts;
  return Math.abs(by + to.room - from.room) <= 1 ? by : 0;
}

/** The list `el` scrolls in, if any. */
function listOf(el: HTMLElement): HTMLElement | null {
  let at = el.parentElement;
  while (at && !/auto|scroll/.test(getComputedStyle(at).overflowY)) at = at.parentElement;
  return at;
}

/** ONE HAND FOR A LIST, not one for each thing held in it: of two, the first to be told of a change judged the other
 *  by where that change had just put it, out of view, and let go of it. */
const hands = new Map<HTMLElement, ReturnType<typeof handOn>>();

function handOn(list: HTMLElement) {
  /** The one opened last is at the end, and is the one that keeps its place. */
  const held: HTMLElement[] = [];
  let was: Place;
  let ours: boolean;
  const measure = (): Place => {
    const el = held.at(-1)!;
    const starts = list.getBoundingClientRect().top;
    const top = el.getBoundingClientRect().top - starts + list.scrollTop;
    return { top, height: el.offsetHeight, room: list.clientHeight, scroll: list.scrollTop, starts };
  };
  /** Settles who holds the list through the next change. While the thing is in view the browser's own hand is off: two
   *  would move it twice. Out of view the list is the browser's, or what a person has scrolled away to read would move
   *  under them. */
  const settle = (now: Place) => {
    was = now;
    ours = seen(now);
    list.style.overflowAnchor = ours ? "none" : "";
  };
  const changed = () => {
    const now = measure();
    // In a list that got shorter the browser has scrolled back already: what was seen is where it stood before.
    const atEnd = now.scroll >= list.scrollHeight - list.clientHeight - 1;
    const before = { ...was, scroll: atEnd ? Math.max(was.scroll, now.scroll) : now.scroll };
    if (ours && seen(before)) {
      const by = now.top - before.top + pushed(before, now);
      if (Math.abs(by) > 0.5) list.scrollTop = before.scroll + by;
      if (whole(before) && now.height <= now.room && !whole(measure())) held.at(-1)!.scrollIntoView({ block: "nearest" });
    }
    settle(measure());
  };
  // Only the scroll is read here, not where the thing is: a change in the same frame has moved it, and is not told yet.
  const scrolled = () => settle({ ...was, scroll: list.scrollTop });
  // A size that changes is told before it is painted, and so is a row that comes, goes or changes places.
  const sizes = new ResizeObserver(changed);
  const observe = () => [list, ...list.children].forEach((part) => sizes.observe(part));
  const rows = new MutationObserver(() => {
    observe();
    changed();
  });
  observe();
  rows.observe(list, { childList: true, subtree: true });
  list.addEventListener("scroll", scrolled, { passive: true });
  return {
    take(el: HTMLElement) {
      held.push(el);
      settle(measure());
    },
    /** The one opened before the last has its place kept again, from where it is now. */
    leave(el: HTMLElement) {
      const last = held.at(-1) === el;
      held.splice(held.indexOf(el), 1);
      if (held.length) {
        if (last) settle(measure());
        return;
      }
      sizes.disconnect();
      rows.disconnect();
      list.removeEventListener("scroll", scrolled);
      list.style.overflowAnchor = "";
      hands.delete(list);
    },
  };
}

/** Holds `el`, from where it is now, until what it returns is called. What was whole in view stays whole. Of two in one
 *  list, the one opened last keeps its place. A person who has scrolled away from it is left where they are. */
export function holdInView(el: HTMLElement): () => void {
  const list = typeof ResizeObserver === "function" ? listOf(el) : null;
  if (!list) return () => {};
  const hand = hands.get(list) ?? handOn(list);
  hands.set(list, hand);
  hand.take(el);
  return () => hand.leave(el);
}
