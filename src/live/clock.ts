// One second-hand for the whole page: every elapsed time ticks from the same interval.
import { useSyncExternalStore } from "react";

let now = Date.now();
const listeners = new Set<() => void>();
let timer: number | undefined;

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (timer === undefined) {
    // Nothing ticked since the last reader left, so the hand still points at that moment.
    now = Date.now();
    timer = window.setInterval(() => {
      now = Date.now();
      for (const l of listeners) l();
    }, 1000);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}

export const useNow = () => useSyncExternalStore(subscribe, () => now);

export function duration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** A duration that fits a card slot: seconds only while they matter. */
export function short(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 10) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d`;
}

export const since = (iso: string | null | undefined, at = Date.now()) =>
  iso ? at - new Date(iso).getTime() : null;

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "2 h ago", "yesterday" — a past moment as a person says it. */
export function ago(iso: string | null | undefined, at = Date.now()): string {
  if (!iso) return "";
  const diff = (new Date(iso).getTime() - at) / 1000;
  // A time this browser cannot read has no distance from now; formatting one throws.
  if (!Number.isFinite(diff)) return "";
  const abs = Math.abs(diff);
  if (abs < 45) return "just now";
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(diff / 3600), "hour");
  return rtf.format(Math.round(diff / 86_400), "day");
}

/** A moment as written by a tracker or a forge, in the reader's own calendar; the text it was given
 *  when it is not a moment this browser can read. */
export function exactly(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : at.toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const money = (usd: number | null | undefined) =>
  usd == null ? "—" : `$${usd.toFixed(2)}`;
