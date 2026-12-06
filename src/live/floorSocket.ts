// The floor's socket (`/api/stream`): the project list and the tech-lead's conversation for the
// project on screen, pushed as they change. Reconnects with backoff; the screen says so meanwhile.
import type { QueryClient } from "@tanstack/react-query";
import { token } from "../api/http";
import { keys } from "../api/queries";
import type { MessagesRead, ProjectRow } from "../api/types";
import { backoff, type Ended, endedOf, FLOOR_READ, MAX_ATTEMPTS, reopenAfter } from "./gate";
import { type Link, useLive } from "./status";

interface UpdateFrame {
  kind: "update";
  project?: string;
  projects?: ProjectRow[] | null;
  chat?: MessagesRead | null;
}

export interface FloorSocket {
  follow: (project: string) => void;
  close: () => void;
}

export function startFloorSocket(client: QueryClient): FloorSocket {
  let ws: WebSocket | null = null;
  let project = "";
  let tries = 0;
  let timer: number | undefined;
  let stopped = false;
  // Set by a `bye` that carries `ended`: the gate said no, so the way back is to ask it.
  let ended: Ended | null = null;

  const show = (e: Ended | null, plain: Link) => useLive.getState().set(e ? { floor: "ended", floorEnded: e } : { floor: plain });

  const url = () => {
    const u = new URL("/api/stream", location.href);
    u.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const t = token();
    if (t) u.searchParams.set("token", t);
    if (project) u.searchParams.set("project", project);
    return u.toString();
  };

  const open = () => {
    if (stopped) return;
    const sock = new WebSocket(url());
    ws = sock;
    sock.onopen = () => {
      ended = null;
      useLive.getState().set({ floor: "live", floorEnded: null });
    };
    sock.onmessage = (ev) => {
      let frame: UpdateFrame | { kind: string; reason?: string; ended?: unknown };
      try {
        frame = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (frame.kind === "update") {
        tries = 0;
        const f = frame as UpdateFrame;
        // `null` is a section the server could not read: the last list stands, never an empty one.
        if (Array.isArray(f.projects)) client.setQueryData(keys.projects, f.projects);
        if (f.chat && f.project) client.setQueryData(keys.messages(f.project), f.chat);
      } else if (frame.kind === "bye") {
        ended = endedOf(frame);
        useLive.getState().set(ended ? { floor: "ended", floorEnded: ended } : { floor: "reconnecting" });
      }
    };
    sock.onclose = () => {
      if (stopped) return;
      const spent = tries >= MAX_ATTEMPTS;
      // An ending the server named stays what it was, even out of attempts: never "offline".
      show(ended, spent ? "offline" : "reconnecting");
      if (spent) return;
      const wait = backoff(tries++) * (0.75 + Math.random() * 0.5);
      timer = ended
        ? reopenAfter(FLOOR_READ, wait, () => stopped, open, show, () => sock.onclose?.(new CloseEvent("close")))
        : window.setTimeout(open, wait);
    };
  };

  open();
  return {
    follow(next) {
      if (next === project) return;
      project = next;
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ project: next }));
    },
    close() {
      stopped = true;
      window.clearTimeout(timer);
      ws?.close();
    },
  };
}
