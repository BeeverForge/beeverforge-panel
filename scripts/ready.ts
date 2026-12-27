// Waiting for a server that is starting (scripts/ci-stage.mjs).
import type { ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

/** Until `url` answers, or `child` is gone, or `within` ms have passed.
 *
 *  `each` IS HOW LONG ONE REQUEST IS GIVEN, and it has to be far more than the answer takes. The stage is
 *  asked for the core's list of projects, which reads each project's box and took 1.5 to 2.2 seconds on
 *  CI's runners. At two seconds a request, a runner a little slower than the others gave up on every one
 *  just before its answer, for the whole 90 seconds, and the core logs no request whose caller has left:
 *  it read as a core that had stopped. A server that is not listening yet refuses at once, whatever this is. */
export async function ready(
  label: string,
  url: string,
  child?: Pick<ChildProcess, "exitCode" | "signalCode">,
  { within = 90_000, each = 30_000, pause = 500 } = {},
): Promise<void> {
  const deadline = Date.now() + within;
  while (Date.now() < deadline) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) throw new Error(`${label} exited before it was ready`);
    try {
      const limit = Math.max(1, Math.min(each, deadline - Date.now()));
      if ((await fetch(url, { signal: AbortSignal.timeout(limit) })).ok) return;
    } catch {
      // Still starting.
    }
    await delay(pause);
  }
  throw new Error(`${label} did not answer at ${url} within ${within / 1000} seconds`);
}