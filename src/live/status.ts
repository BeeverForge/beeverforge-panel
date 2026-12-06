// What the page knows about its own connections, so the screen can be honest about them: a floor
// read over a dead stream is shown as stale, never as calm.
import { create } from "zustand";
import type { Ended } from "./gate";

export type Link = "connecting" | "live" | "reconnecting" | "ended" | "offline";

interface LiveState {
  engine: Link;
  floor: Link;
  product: Link;
  /** When the last engine frame or read landed (ms epoch), or null before the first. */
  engineAt: number | null;
  endedWhy: string;
  /** Why each stream last ended, as the server said it; null while it has not ended. */
  engineEnded: Ended | null;
  floorEnded: Ended | null;
  productEnded: Ended | null;
  set: (patch: Partial<Omit<LiveState, "set">>) => void;
}

export const useLive = create<LiveState>((set) => ({
  engine: "connecting",
  floor: "connecting",
  product: "connecting",
  engineAt: null,
  endedWhy: "",
  engineEnded: null,
  floorEnded: null,
  productEnded: null,
  set: (patch) => set(patch),
}));

/** The floor is stale when no frame or read has landed for this long. */
export const STALE_AFTER_MS = 45_000;
