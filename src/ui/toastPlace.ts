// Where the toasts stand while a dialog, a drawer or a dropped panel is open, so that none lies
// over its controls (#286). A drawer's buttons are at its bottom right, the corner the toasts keep,
// and an error toast stays until it is dismissed: in a 1440 by 900 window it took the press meant
// for the card form's Create card.
//
// The toasts keep their corner while it is clear of every open overlay's columns. Otherwise they
// stand at the bottom just left of the leftmost overlay, beside the drawer they speak about. Where
// that leaves no room either (a phone, where a drawer is the whole width), the overlays give up a
// strip at the bottom instead: `room`, which their CSS reads as `--toast-room`.
//
// Only the overlays' columns are read, never their heights. An overlay's height changes with the
// room handed to it, so a rule that read heights would take the room back as soon as it was given.

/** Every open overlay. The panel's dialogs, drawers, palette and dropped panels are all Radix
 *  dialogs, each with this role on the box a person sees. */
export const OVERLAYS = '[role="dialog"], [role="alertdialog"]';

/** Pass to an overlay's `onInteractOutside`. A press on a toast is not a press outside the open
 *  dialog: Radix would take it for one and close the dialog, and whatever was typed in it with it,
 *  when the person only dismissed the toast (#286). Radix asks once the click is over, and by then
 *  a dismissed toast has left the page, so the mark is on each toast (`data-toast` in toast.tsx),
 *  which its own buttons are still inside, and not on the region it has left. */
export function keepOpenForToasts(e: Event) {
  if (e.target instanceof Element && e.target.closest("[data-toast]")) e.preventDefault();
}

/** An open overlay's columns, as the browser lays them out. */
export interface Span {
  left: number;
  right: number;
}

export interface Placement {
  /** The toasts' distance from the viewport's right edge. */
  right: number;
  /** How much the bottom of the screen the overlays leave to the toasts; 0 when they need none. */
  room: number;
}

/** The toasts' distance from the viewport's edges, as `.region` in toast.module.css sets it. */
export const EDGE = 20;
/** Between the toasts and an overlay they stand beside: the 10px a list keeps between its items. */
export const GAP = 10;

/** `stack` is the toasts' list: as wide as a toast even while it is empty, so that the first toast
 *  of an open drawer appears where it will stay instead of sliding there over the drawer. */
export function placeToasts(viewport: number, stack: { width: number; height: number }, overlays: Span[]): Placement {
  const left = viewport - EDGE - stack.width;
  const right = viewport - EDGE;
  if (stack.width <= 0 || overlays.every((o) => o.right + GAP <= left || o.left >= right + GAP)) return { right: EDGE, room: 0 };
  const leftmost = Math.min(...overlays.map((o) => o.left));
  if (leftmost - GAP - stack.width >= EDGE) return { right: viewport - leftmost + GAP, room: 0 };
  // The overlays' bottom stops EDGE above the toasts, which stand EDGE above the screen's bottom.
  // With no toast up, nothing is asked of them.
  return { right: EDGE, room: stack.height > 0 ? Math.ceil(stack.height) + 2 * EDGE : 0 };
}
