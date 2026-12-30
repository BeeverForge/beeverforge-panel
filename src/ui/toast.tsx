// What the server said about an action, said once and announced to a screen reader. Errors stay
// until dismissed; everything else leaves after a few seconds, and so does an answer the server
// refused where the page keeps the refusal beside what was pressed. The same words said again take
// the place of the copy on screen (#466). While a dialog or a drawer is open,
// the toasts stand clear of it (toastPlace.ts).
import { create } from "zustand";
import { useOffers } from "../api/offers";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import s from "./toast.module.css";
import { Icon } from "./Icon";
import { OVERLAYS, placeToasts } from "./toastPlace";

export type ToastTone = "ok" | "warn" | "alarm" | "info";

interface Toast {
  id: number;
  title: string;
  body?: string;
  tone: ToastTone;
  /** How long it stays (ms); without it, by its tone. */
  leaves?: number;
  /** Its words are the same for each act of a burst, so they are said once, under the last one's title. */
  once?: boolean;
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, "id">) => void;
  drop: (id: number) => void;
}

let seq = 1;

const says = (t: Omit<Toast, "id">) => JSON.stringify([t.tone, t.once ? "" : t.title, t.body ?? ""]);
/** Longer than the others: a refusal is a sentence to read, with what to do instead. */
const REFUSAL_MS = 12_000;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  push: (t) => set((st) => ({ toasts: [...st.toasts.filter((up) => says(up) !== says(t)).slice(-3), { ...t, id: seq++ }] })),
  drop: (id) => set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })),
}));

export const toast = {
  ok: (title: string, body?: string) => useToasts.getState().push({ title, body, tone: "ok" }),
  warn: (title: string, body?: string) => useToasts.getState().push({ title, body, tone: "warn" }),
  info: (title: string, body?: string) => useToasts.getState().push({ title, body, tone: "info" }),
  alarm: (title: string, body?: string, once?: boolean) => useToasts.getState().push({ title, body, tone: "alarm", once }),
  /** A refusal the page also says where it was pressed, so the toast may go. */
  refused: (title: string, body?: string, once?: boolean) => useToasts.getState().push({ title, body, tone: "alarm", once, leaves: REFUSAL_MS }),
};

function Item({ t }: { t: Toast }) {
  const drop = useToasts((st) => st.drop);
  const { said } = useOffers();
  useEffect(() => {
    if (t.tone === "alarm" && !t.leaves) return;
    const id = window.setTimeout(() => drop(t.id), t.leaves ?? 5200);
    return () => window.clearTimeout(id);
  }, [t, drop]);
  return (
    <li className={s.toast} data-tone={t.tone} data-toast="">
      <Icon name={t.tone === "alarm" || t.tone === "warn" ? "alert" : t.tone === "ok" ? "check" : "clock"} size={15} />
      <div className={s.text}>
        <strong>{t.title}</strong>
        {t.body && <span>{said(t.body)}</span>}
      </div>
      <button type="button" className={s.close} onClick={() => drop(t.id)} aria-label="Dismiss">
        <Icon name="close" size={13} />
      </button>
    </li>
  );
}

/** A body read to its end: its last row is in sight. The padding after that row is not a thing to
 *  read, so a body that stops only that far short is at its end for the person, as it is when a
 *  press scrolled its button flush with the foot (a click that retries scrolls it there): left
 *  there, the button was out of sight once the foot rose, 105 px short of it in the failed run of
 *  #342. Two pixels more for the browser's rounding. */
function readToItsEnd(el: HTMLElement) {
  const padding = parseFloat(getComputedStyle(el).paddingBottom) || 0;
  return el.scrollHeight > el.clientHeight && el.scrollTop + el.clientHeight >= el.scrollHeight - padding - 2;
}

/** Stands the toasts clear of every open overlay, and gives the overlays the room the toasts ask of
 *  them (toastPlace.ts). The region is moved by its style, never rendered again: the live region
 *  is the same element from first to last, so a screen reader keeps announcing what is added. */
function stand(region: HTMLElement, list: HTMLElement) {
  const root = document.documentElement;
  const open = Array.from(document.querySelectorAll(OVERLAYS));
  const at = placeToasts(root.clientWidth, list.getBoundingClientRect(), open.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0));
  region.style.right = `${at.right}px`;
  const room = at.room ? `${at.room}px` : "";
  if (room === root.style.getPropertyValue("--toast-room")) return;
  // A dialog read to its end, where its buttons are, stays at its end as its foot rises for the
  // toasts or falls back: on a phone, the button just pressed stays in sight to press again.
  const ends = open
    .flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>("[data-scrolls]")))
    .filter(readToItsEnd);
  if (room) root.style.setProperty("--toast-room", room);
  else root.style.removeProperty("--toast-room");
  for (const el of ends) el.scrollTop = el.scrollHeight;
}

export function Toaster() {
  const toasts = useToasts((st) => st.toasts);
  const region = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const again = useCallback(() => {
    if (region.current && list.current) stand(region.current, list.current);
  }, []);

  useLayoutEffect(() => {
    // A Radix dialog is drawn into <body> itself, so one opening or closing is a child added or
    // removed there.
    const portals = new MutationObserver(again);
    portals.observe(document.body, { childList: true });
    window.addEventListener("resize", again);
    // An overlay is read where its entrance ends: a drawer starts 32px right of where it stays.
    document.addEventListener("animationend", again, true);
    return () => {
      portals.disconnect();
      window.removeEventListener("resize", again);
      document.removeEventListener("animationend", again, true);
      document.documentElement.style.removeProperty("--toast-room");
    };
  }, [again]);
  // The stack grows and shrinks with its toasts.
  useLayoutEffect(again, [toasts, again]);

  return (
    <section ref={region} className={s.region} aria-label="Notifications">
      <ol ref={list} aria-live="polite" aria-relevant="additions">
        {toasts.map((t) => (
          <Item key={t.id} t={t} />
        ))}
      </ol>
    </section>
  );
}
