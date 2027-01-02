// A line's lane: how many of its cards it builds at once, and how many hold a place in it now, as the
// server says them beside the line's verdict on the deployment's floor (`per_project[*].lane`,
// `runtime/lanes.reading` at `contract/core-ref`). The panel never makes a size up (PANEL-21).
import type { FloorVerdict } from "../api/types";

export interface Lane {
  /** How many cards the line builds at once: one or more. */
  size: number;
  /** How many hold a place now, as the server counts them; undefined where it did not say. */
  running: number | undefined;
}

/** The lane said beside a line's verdict; undefined where the server said no size, or none that is a
 *  whole number of cards. */
export function laneOf(verdict: FloorVerdict | null | undefined): Lane | undefined {
  const size = verdict?.lane?.lane;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1) return undefined;
  const running = verdict?.lane?.running;
  return { size, running: typeof running === "number" ? running : undefined };
}

/** How many of a line's cards run: "2 of 3 running" in the server's numbers where it said the lane
 *  (a card that waits for a person holds no place in it), else "3 running", the cards on the line. */
export function runningSaid(lane: Lane | undefined, onLine: number): string {
  return lane && lane.running !== undefined ? `${lane.running} of ${lane.size} running` : `${onLine} running`;
}
