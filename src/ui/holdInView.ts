// Keeps a thing where the person sees it while what is around it in its list changes.
//
// WHAT LANDS ABOVE A THING PUSHES IT DOWN, AND NOTHING SCROLLS, so nothing done as it opens can prevent it: a
// question asked just after its sheet was whole in view, and went under the edge as the next read was drawn above
// the list. The browser holds a place by itself only in a list that is scrolled, never in one at its top, and Safari
// did not before its version 27.

/** What is held, the last to come last. Of two in one list, the one opened last keeps its place. */
const held: HTMLElement[] = [];

/** The list `el` scrolls in, if any. */
function listOf(el: HTMLElement): HTMLElement | null {
  let at = el.parentElement;
  while (at && !/auto|scroll/.test(getComputedStyle(at).overflowY)) at = at.parentElement;
  return at;
}

/** What is held in `list`: the one opened last. */
const heldIn = (list: HTMLElement) => held.filter((h) => list.contains(h)).at(-1);

/** While what is held is in view the browser's own hand is off: two would move it twice. Out of view the list is the
 *  browser's again, or what a person has scrolled away to read would move under them. */
function shareWithBrowser(list: HTMLElement) {
  const el = heldIn(list)?.getBoundingClientRect();
  const view = list.getBoundingClientRect();
  list.style.overflowAnchor = el && el.bottom > view.top && el.top < view.bottom ? "none" : "";
}

/** Holds `el`, from where it is now, until what it returns is called. What was whole in view stays whole. A person
 *  who has scrolled away from it is left where they are. */
export function holdInView(el: HTMLElement): () => void {
  const list = typeof ResizeObserver === "function" ? listOf(el) : null;
  if (!list) return () => {};
  /** Where it is in what the list holds, wherever that is scrolled to, and how far that is. */
  const measure = () => ({
    top: el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop,
    height: el.offsetHeight,
    room: list.clientHeight,
    scroll: list.scrollTop,
  });
  let was = measure();
  const scrolled = () => {
    was.scroll = list.scrollTop;
    shareWithBrowser(list);
  };
  const hold = () => {
    const now = measure();
    const { top, height, room } = was;
    // In a list that got shorter the browser has scrolled back already: what was seen is where it stood before.
    const from = now.scroll >= list.scrollHeight - list.clientHeight - 1 ? Math.max(was.scroll, now.scroll) : now.scroll;
    was = now;
    // Whose hand it is was settled before the change: the browser's has moved the list by now.
    const ours = heldIn(list) === el && list.style.overflowAnchor === "none";
    if (ours && top + height > from && top < from + room) {
      if (Math.abs(now.top - top) > 0.5) list.scrollTop = from + now.top - top;
      const whole = top >= from - 1 && top + height <= from + room + 1;
      if (whole && now.height <= now.room) el.scrollIntoView({ block: "nearest" });
    }
    scrolled();
  };
  // A size that changes is told before it is painted, and so is a row that comes, goes or changes places.
  const sizes = new ResizeObserver(hold);
  const observe = () => [list, ...list.children].forEach((part) => sizes.observe(part));
  const rows = new MutationObserver(() => {
    observe();
    hold();
  });
  observe();
  rows.observe(list, { childList: true, subtree: true });
  list.addEventListener("scroll", scrolled, { passive: true });
  held.push(el);
  shareWithBrowser(list);
  return () => {
    sizes.disconnect();
    rows.disconnect();
    list.removeEventListener("scroll", scrolled);
    held.splice(held.indexOf(el), 1);
    shareWithBrowser(list);
  };
}
