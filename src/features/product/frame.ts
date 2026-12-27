// The product page's frame (#225): one conversation in focus, the conversations on a rail beside it,
// and one secondary panel, closed until asked for, that the person can widen or narrow. What each
// width does, and what is remembered between visits, is decided here.
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { IconName } from "../../ui/Icon";

/** Where the page is drawn. Wide: the rail sits beside the conversation. Laptop: the rail is a
 *  drawer, the panel still sits beside. Phone: the rail and the panel are sheets over it. */
export type Fit = "wide" | "laptop" | "phone";
const WIDE = "(min-width: 1280px)";
const PHONE = "(max-width: 760px)";

/** A browser that cannot answer (a test's, a server's) is given the wide page, which hides nothing. */
export function fitNow(): Fit {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "wide";
  return window.matchMedia(WIDE).matches ? "wide" : window.matchMedia(PHONE).matches ? "phone" : "laptop";
}

export function useFit(): Fit {
  const [fit, setFit] = useState(fitNow);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const queries = [window.matchMedia(WIDE), window.matchMedia(PHONE)];
    const changed = () => setFit(fitNow());
    for (const q of queries) q.addEventListener("change", changed);
    return () => {
      for (const q of queries) q.removeEventListener("change", changed);
    };
  }, []);
  return fit;
}

/** The product's views, one at a time in the panel. For you comes first and carries a count. */
export type PanelId = "you" | "reqs" | "cards" | "docs" | "system";
export const VIEWS: { id: Exclude<PanelId, "you">; label: string; icon: IconName }[] = [
  { id: "reqs", label: "Requirements", icon: "requirements" },
  { id: "cards", label: "Cards", icon: "board" },
  { id: "docs", label: "Documents", icon: "file" },
  { id: "system", label: "System", icon: "system" },
];
export const PANEL_TITLE: Record<PanelId, string> = { you: "For you", reqs: "Requirements", cards: "Cards", docs: "Documents", system: "System" };
/** The open panel's title, by the key the focus finds it with. */
export const PANEL_TITLE_KEY = "product:panel";
export const asPanel = (v: string | null): PanelId | "" => (v && v in PANEL_TITLE ? (v as PanelId) : "");

/** What the browser keeps between visits. Private mode keeps nothing, and the page works as new. */
export const KEPT = { rail: "bf.prod.rail", panel: "bf.prod.panel", width: "bf.prod.panelw" } as const;
export function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function keep(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: forgotten with the tab */
  }
}

/** The panel's width: 440 px until the person moves its edge, never under 320 or over 720, and
 *  never so wide that the conversation beside it has less than 420 px. */
export const PANEL = { min: 320, max: 720, start: 440 } as const;
const CHAT_MIN = 420;
export const keptWidth = () => {
  const w = Number(kept(KEPT.width));
  return Number.isFinite(w) && w >= PANEL.min && w <= PANEL.max ? Math.round(w) : PANEL.start;
};
/** The widest the panel may be in a room this wide, with a rail of this width docked beside it. */
export const widest = (room: number, rail: number) => Math.max(PANEL.min, Math.min(PANEL.max, room - rail - CHAT_MIN));

/** Where the room starts under the top bar, so it fills the screen below it and no further: the bar
 *  takes a second row on a narrow line page, and the room is measured rather than told. */
export function useRoomTop(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => el.style.setProperty("--room-top", `${Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY))}px`);
    measure();
    window.addEventListener("resize", measure);
    const bar = document.querySelector("header");
    const seen = bar && typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (bar) seen?.observe(bar);
    return () => {
      window.removeEventListener("resize", measure);
      seen?.disconnect();
    };
  }, [ref]);
}
