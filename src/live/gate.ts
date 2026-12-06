// After the server ends a stream, the page asks the gate (a plain read of the floor) whether the
// session is still valid, and reopens only once it answers. Every wait and every count is bounded.
import { get } from "../api/http";

/** How many times a stream is reopened before the page stops and says it is offline. */
export const MAX_ATTEMPTS = 8;

/** The wait before attempt `n` (0-based): doubling from `base`, never past 30s. */
export const backoff = (n: number, base = 1000) => Math.min(30_000, base * 2 ** Math.min(n, 5));

/** True when the gate answered the credential this page holds. */
export async function askGate(): Promise<boolean> {
  try {
    await get("/api/v1/floor");
    return true;
  } catch {
    return false;
  }
}

/** What a `bye` frame says of the credential: present when the gate ended the socket. */
export function endedOf(frame: unknown): { why?: string; detail?: string } | null {
  const f = frame as { ended?: unknown; data?: { ended?: unknown } } | null;
  const e = f?.data?.ended ?? f?.ended;
  return e && typeof e === "object" ? (e as { why?: string; detail?: string }) : null;
}
