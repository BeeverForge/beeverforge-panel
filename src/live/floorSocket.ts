// The floor's socket (`/api/stream`): the project list and the tech-lead's conversation for the
// project on screen, pushed as they change. Reconnects with backoff; the screen says so meanwhile.
import type { QueryClient } from "@tanstack/react-query";
import { token } from "../api/http";
import { keys } from "../api/queries";
import type { MessagesRead, ProjectRow } from "../api/types";
import { askGate, backoff, endedOf, MAX_ATTEMPTS } from "./gate";
import { useLive } from "./status";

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
  let ended = false;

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
      tries = 0;
      ended = false;
      useLive.getState().set({ floor: "live" });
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
        if (f.chat && f.project) client.setQueryData(keys.messages(f.project), f.chat);
      } else if (frame.kind === "bye") {
        ended = endedOf(frame) !== null;
        useLive.getState().set({ floor: ended ? "ended" : "reconnecting" });
      }
    };
    sock.onclose = () => {
      if (stopped) return;
      if (tries >= MAX_ATTEMPTS) {
        useLive.getState().set({ floor: "offline" });
        return;
      }
      const attempt = tries++;
      const wait = backoff(attempt) * (0.75 + Math.random() * 0.5);
      if (!ended) {
        useLive.getState().set({ floor: "reconnecting" });
        timer = window.setTimeout(open, wait);
        return;
      }
      useLive.getState().set({ floor: "ended" });
      timer = window.setTimeout(async () => {
        if (stopped) return;
        if (await askGate()) open();
        else if (!stopped) sock.onclose?.(new CloseEvent("close"));
      }, wait);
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
