// Where focus goes back to when a dialog, a drawer or the palette closes. None of them has a Radix
// trigger, so Radix would focus a trigger that is not there. The opener is remembered as it is left,
// and found again on close: itself, else what now stands for the same thing, else the nearest
// ancestor still on the page, else the main region.

export interface Opener {
  el: HTMLElement;
  key: string | null;
  /** Nearest first, taken while they were still in the document: a removed node loses its parents. */
  ancestors: HTMLElement[];
}

const KEY = "data-focus-key";

/** Nothing holds the focus: what held it was taken off the page, or disabled under it. */
export const focusLost = () => !document.activeElement || document.activeElement === document.body || document.activeElement.matches(":disabled");

/** What holds focus now, to be handed back by `restoreFocus`; null when nothing does. */
export function rememberOpener(): Opener | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  const ancestors: HTMLElement[] = [];
  for (let p = el.parentElement; p; p = p.parentElement) ancestors.push(p);
  return { el, key: el.getAttribute(KEY), ancestors };
}

function focusable(el: HTMLElement): boolean {
  if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.tabIndex = -1;
  el.focus();
  return document.activeElement === el;
}

/** Focuses what carries `data-focus-key` with this value; false when nothing on the page does. */
export function focusKey(key: string): boolean {
  const el = [...document.querySelectorAll<HTMLElement>(`[${KEY}]`)].find((e) => e.getAttribute(KEY) === key);
  return !!el && focusable(el);
}

/** Focuses where the opener was, or its stand-in. Returns false only when nothing could take focus. */
export function restoreFocus(opener: Opener | null): boolean {
  if (opener?.el.isConnected && focusable(opener.el)) return true;
  if (opener?.key && focusKey(opener.key)) return true;
  for (const a of opener?.ancestors ?? []) {
    if (a.isConnected && a !== document.body && a !== document.documentElement && focusable(a)) return true;
  }
  const main = document.getElementById("main");
  return main ? focusable(main) : false;
}
