// Temporary diagnostics for panel#344. Only the e2e test supplies this identifier; never print
// headers, URLs, bodies or errors, which can contain a person's credentials or other private data.
import type { ClientRequest, IncomingMessage, ServerResponse } from "node:http";

export const WHOAMI_TRACE_HEADER = "x-panel-e2e-trace";

export function traceId(req: Pick<IncomingMessage, "method" | "url" | "headers">): string | undefined {
  if (process.env.PANEL_TRACE_WHOAMI !== "1" || req.method !== "GET" || req.url !== "/api/v1/whoami") return;
  const id = req.headers[WHOAMI_TRACE_HEADER];
  return typeof id === "string" && /^pw-[0-9]+-[0-9]+$/.test(id) ? id : undefined;
}

export function traceWhoami(id: string | undefined, boundary: string, event: string, extra: Record<string, number | boolean> = {}) {
  if (id) console.log(`[whoami-trace] ${JSON.stringify({ at: Date.now(), id, boundary, event, ...extra })}`);
}

export function traceIncoming(req: IncomingMessage, res: ServerResponse, boundary: string): string | undefined {
  const id = traceId(req);
  if (!id) return;
  traceWhoami(id, boundary, "received");
  req.once("aborted", () => traceWhoami(id, boundary, "request-aborted"));
  res.once("finish", () => traceWhoami(id, boundary, "response-finished", { status: res.statusCode }));
  res.once("close", () => traceWhoami(id, boundary, "response-closed", { finished: res.writableFinished }));
  return id;
}

export function traceOutgoing(out: ClientRequest, id: string | undefined) {
  if (!id) return;
  out.once("socket", (socket) => {
    traceWhoami(id, "sim-to-rig", "socket", { reused: out.reusedSocket });
    if (socket.connecting) socket.once("connect", () => traceWhoami(id, "sim-to-rig", "connected"));
  });
  out.once("finish", () => traceWhoami(id, "sim-to-rig", "request-finished"));
  out.once("response", (response) => traceWhoami(id, "sim-to-rig", "response-headers", { status: response.statusCode ?? 0 }));
  out.once("error", () => traceWhoami(id, "sim-to-rig", "error"));
  out.once("close", () => traceWhoami(id, "sim-to-rig", "closed"));
}
