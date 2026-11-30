import type { FloorVerdict } from "../api/types";
import type { Tone } from "../ui/Button";

/** The dot beside a line's name: gold only for a line that is moving, else its level's colour. */
export function toneOfVerdict(v: FloorVerdict | undefined): Tone {
  if (v?.cause === "running") return "run";
  if (v?.level === "warn" || v?.level === "err") return "alarm";
  return v?.level === "clock" ? "clock" : "idle";
}
