// The floor's socket (`/api/stream`): the project list and the tech-lead's conversation for the
// project on screen, pushed as they change. Reconnects with backoff; the screen says so meanwhile.
import type { QueryClient } from "@tanstack/react-query";
import { adoptStoredToken, nameCredentialIn } from "../api/http";
import { keys } from "../api/queries";
import type { MessagesRead, ProjectRow } from "../api/types";
import { askGate, backoff, cookieRefused, type Ended, endedOf, HEALTHY_AFTER_MS, MAX_ATTEMPTS } from "./gate";
import { useLive } from "./status";

interface UpdateFrame {
  kind: "update";
  project?: string;
  projects?: ProjectRow[] | null;
  chat?: MessagesRead | null;
}

const ADDRESS = "/api/stream";

export interface FloorSocket {
  follow: (project: string) => void;
  close: () => void;
}

/** When the newest row of a conversation was written. The server keeps the newest rows and lets the
 *  oldest go, so of two reads of one conversation the older one ends earlier. */
const newest = (chat: MessagesRead | undefined): string => (chat?.messages ?? []).reduce((last, m) => ((m.ts ?? "") > last ? (m.ts ?? "") : last), "");

export function startFloorSocket(client: QueryClient): FloorSocket {
  let ws: WebSocket | null = null;
  let project = "";
  let tries = 0;
  let timer: number | undefined;
  let stopped = false;
  // Set by a `bye` that carries `ended`: the gate said no, so the way back is to ask it.
  let ended: Ended | null = null;
  // The attempts start over only once a connection has stayed up for HEALTHY_AFTER_MS, never on a
  // frame: a server that sends an `update` and then ends the socket would otherwise never run out
  // of attempts.
  let healthy: number | undefined;
  // The project the server was told of: the one in the address the socket was opened with, or the
  // last one sent. One followed while the socket was still opening was in neither.
  let told = "";

  const url = (named: boolean) => {
    const u = new URL(ADDRESS, location.href);
    u.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    if (named) nameCredentialIn(u);
    if (project) u.searchParams.set("project", project);
    told = project;
    return u.toString();
  };

  const tell = (sock: WebSocket) => {
    sock.send(JSON.stringify({ project }));
    told = project;
  };

  // THE COOKIE SAYS WHO THIS IS, and the address does not: every hop writes an address in its log. `named` is
  // the one exception, for a server that has just refused the cookie and not the credential.
  const open = (named = false) => {
    if (stopped) return;
    // A cookie that ran out or was cleared while the page was open is made again.
    adoptStoredToken();
    const sock = new WebSocket(url(named));
    let opened = false;
    const again = async () => open(!opened && !named && (await cookieRefused(ADDRESS)));
    ws = sock;
    sock.onopen = () => {
      opened = true;
      if (project !== told) tell(sock);
      ended = null;
      useLive.getState().set({ floor: "live", floorEnded: null });
      window.clearTimeout(healthy);
      healthy = window.setTimeout(() => (tries = 0), HEALTHY_AFTER_MS);
    };
    sock.onmessage = (ev) => {
      let frame: UpdateFrame | { kind: string; reason?: string; ended?: unknown };
      try {
        frame = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (frame.kind === "update") {
        const f = frame as UpdateFrame;
        // `null` is a section the server could not read: the last list stands, never an empty one.
        if (Array.isArray(f.projects)) client.setQueryData(keys.projects, f.projects);
        if (f.chat && f.project) {
          const key = keys.messages(f.project);
          // Told which project is on screen, the server answers with what it read last, which can be
          // older than the page's own read: drawn over it, a question just asked and its answer would
          // go away until the next frame. The read is asked again instead, and what it says is drawn.
          if (newest(f.chat) < newest(client.getQueryData<MessagesRead>(key))) void client.invalidateQueries({ queryKey: key });
          else client.setQueryData(key, f.chat);
        }
      } else if (frame.kind === "bye") {
        ended = endedOf(frame);
        useLive.getState().set(ended ? { floor: "ended", floorEnded: ended } : { floor: "reconnecting" });
      }
    };
    sock.onclose = () => {
      window.clearTimeout(healthy);
      if (stopped) return;
      if (tries >= MAX_ATTEMPTS) {
        // Out of attempts: an ending the server named stays what it was, never "offline".
        useLive.getState().set(ended ? { floor: "ended", floorEnded: ended } : { floor: "offline" });
        return;
      }
      const attempt = tries++;
      const wait = backoff(attempt) * (0.75 + Math.random() * 0.5);
      if (!ended) {
        useLive.getState().set({ floor: "reconnecting" });
        timer = window.setTimeout(() => void again(), wait);
        return;
      }
      useLive.getState().set({ floor: "ended", floorEnded: ended });
      timer = window.setTimeout(async () => {
        if (stopped) return;
        const answer = await askGate();
        if (stopped) return;
        if (answer === "open") void again();
        else if (answer === "not_allowed") useLive.getState().set({ floor: "ended", floorEnded: { why: "not_allowed", detail: ended?.detail ?? "" } });
        else sock.onclose?.(new CloseEvent("close"));
      }, wait);
    };
  };

  open();
  return {
    follow(next) {
      if (next === project) return;
      project = next;
      if (ws?.readyState === WebSocket.OPEN) tell(ws);
    },
    close() {
      stopped = true;
      window.clearTimeout(timer);
      ws?.close();
    },
  };
}
