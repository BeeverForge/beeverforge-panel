// After the server ends a stream, the page asks the gate (a plain read of the floor) whether the
// session is still valid, and reopens only once it answers. Every wait and every count is bounded.
import { get, Refusal } from "../api/http";

/** How many times a stream is reopened before the page stops and says it is offline. */
export const MAX_ATTEMPTS = 8;

/** The wait before attempt `n` (0-based): doubling from `base`, never past 30s. */
export const backoff = (n: number, base = 1000) => Math.min(30_000, base * 2 ** Math.min(n, 5));

/** The read a credential may always make: the floor's for most, the product room's for a credential
 *  that is for the product area alone. */
export const FLOOR_READ = "/api/v1/floor";
export const PRODUCT_READ = "/api/v1/product/projects";

/** What the gate said: `open` (reopen), `not_allowed` (a 403: stop, retrying cannot help) or `down`
 *  (no answer worth acting on: the check itself failed, so ask again within the bounds). */
export type GateAnswer = "open" | "not_allowed" | "down";

export const askGate = (path: string = FLOOR_READ): Promise<GateAnswer> =>
  get(path).then(
    () => "open",
    (e) => (e instanceof Refusal && e.status === 403 ? "not_allowed" : "down"),
  );

/** Why a stream ended, as the server said it. */
export interface Ended {
  why: string;
  detail?: string;
}

/** What the page says of an ending: "signed out" only when the server said `signed_out`. */
export const endedWord = (e: Ended | null | undefined): string => (e?.why || "ended").replaceAll("_", " ");

/** What a `bye` frame says of the credential: present when the gate ended the socket. */
export function endedOf(frame: unknown): Ended | null {
  const f = frame as { ended?: unknown; data?: { ended?: unknown } } | null;
  const e = (f?.data?.ended ?? f?.ended) as Partial<Ended> | null | undefined;
  if (!e || typeof e !== "object") return null;
  return { why: typeof e.why === "string" ? e.why : "" };
}

/** After `wait`, ask the gate and act on its word: reopen, say "not allowed", or ask again. */
export function reopenAfter(path: string, wait: number, stopped: () => boolean, reopen: () => void, show: (e: Ended, plain: "offline") => void, again: () => void): number {
  return window.setTimeout(async () => {
    const answer = await askGate(path);
    if (stopped()) return;
    if (answer === "open") reopen();
    else if (answer === "not_allowed") show({ why: "not_allowed" }, "offline");
    else again();
  }, wait);
}
