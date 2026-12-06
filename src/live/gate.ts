// After the server ends a stream, the page asks the gate (a plain read of the floor) whether the
// session is still valid, and reopens only once it answers. Every wait and every count is bounded.
import { get, Refusal } from "../api/http";

/** How many times a stream is reopened before the page stops and says it is offline. */
export const MAX_ATTEMPTS = 8;

/** The wait before attempt `n` (0-based): doubling from `base`, never past 30s. */
export const backoff = (n: number, base = 1000) => Math.min(30_000, base * 2 ** Math.min(n, 5));

/** How long a connection must stay up before it counts as healthy and the attempts start over. */
export const HEALTHY_AFTER_MS = 30_000;

/** The read a credential may always make: the floor's for most, the product room's for a credential
 *  that is for the product area alone. */
export const FLOOR_READ = "/api/v1/floor";
export const PRODUCT_READ = "/api/v1/product/projects";

/** What the gate said: `open` (reopen), `not_allowed` (a 403: stop, retrying cannot help) or `down`
 *  (no answer worth acting on: the check itself failed, so ask again within the bounds). */
export type GateAnswer = "open" | "not_allowed" | "down";

export async function askGate(path: string = FLOOR_READ): Promise<GateAnswer> {
  try {
    await get(path);
    return "open";
  } catch (e) {
    return e instanceof Refusal && e.status === 403 ? "not_allowed" : "down";
  }
}

/** Why a stream ended, as the server said it. */
export interface Ended {
  why: string;
  detail: string;
}

/** What the page says of an ending: "signed out" only when the server said so. */
export function endedWord(e: Ended | null | undefined): string {
  if (!e) return "ended";
  if (e.why === "signed_out") return "signed out";
  return (e.why || "ended").replaceAll("_", " ");
}

/** What a `bye` frame says of the credential: present when the gate ended the socket. */
export function endedOf(frame: unknown): Ended | null {
  const f = frame as { ended?: unknown; data?: { ended?: unknown } } | null;
  const e = f?.data?.ended ?? f?.ended;
  if (!e || typeof e !== "object") return null;
  const { why, detail } = e as { why?: unknown; detail?: unknown };
  return { why: typeof why === "string" ? why : "", detail: typeof detail === "string" ? detail : "" };
}
