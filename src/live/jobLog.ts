// A run's log as it is written (`/api/jobs/{project}/{issue}/stream`). One EventSource per run,
// shared by every component that shows it, closed when the last one unmounts. The browser's own
// reconnect carries `Last-Event-ID`, so a dropped connection resumes without repeating lines.
import { useEffect, useSyncExternalStore } from "react";
import type { JournalEvent } from "../api/types";
import { seg } from "../api/http";
import { useWords } from "../api/words";
import { askGate, backoff, HEALTHY_AFTER_MS, MAX_ATTEMPTS } from "./gate";

export type LogLink = "connecting" | "live" | "reconnecting" | "ended";

interface Feed {
  events: JournalEvent[];
  dropped: number;
  link: LogLink;
  source: EventSource | null;
  users: number;
  listeners: Set<() => void>;
  snapshot: { events: JournalEvent[]; link: LogLink; dropped: number };
  closeTimer?: number;
  tries: number;
  healthy?: number;
}

const feeds = new Map<string, Feed>();
const CAP = 3000;

function feedFor(project: string, issue: string): Feed {
  const key = `${project}#${issue}`;
  let feed = feeds.get(key);
  if (!feed) {
    feed = { events: [], dropped: 0, link: "connecting", source: null, users: 0, tries: 0, listeners: new Set(), snapshot: { events: [], link: "connecting", dropped: 0 } };
    feeds.set(key, feed);
  }
  return feed;
}

function publish(feed: Feed) {
  feed.snapshot = { events: feed.events, link: feed.link, dropped: feed.dropped };
  for (const fn of feed.listeners) fn();
}

function open(project: string, issue: string, feed: Feed, ended: string) {
  const es = new EventSource(`/api/jobs/${seg(project)}/${seg(issue)}/stream`);
  feed.source = es;
  es.onopen = () => {
    feed.link = "live";
    publish(feed);
    // Neither opening nor a line is health. A fresh source replays the journal from its first line,
    // so a server that ends it right after the replay would start the count over every time and
    // reopen without limit; only a connection that stays up this long starts the attempts over.
    window.clearTimeout(feed.healthy);
    feed.healthy = window.setTimeout(() => (feed.tries = 0), HEALTHY_AFTER_MS);
  };
  es.onmessage = (ev) => {
    try {
      const e = JSON.parse(ev.data) as JournalEvent;
      const full = feed.events.length >= CAP;
      if (full) feed.dropped += 1;
      const next = full ? feed.events.slice(-CAP + 1) : feed.events.slice();
      next.push(e);
      feed.events = next;
      feed.link = "live";
      publish(feed);
    } catch {
      /* a line that is not JSON is not a log line */
    }
  };
  es.onerror = () => {
    if (es.readyState !== EventSource.CLOSED) {
      feed.link = "reconnecting";
      publish(feed);
      return;
    }
    // Refused or given up on: the browser will not try again, so the gate is asked.
    endedBy(es);
  };
  // Ended by the server: a fresh source replays the journal from its first line, so the feed is
  // emptied first rather than written under itself.
  es.addEventListener(ended, () => {
    es.close();
    endedBy(es);
  });

  function endedBy(source: EventSource) {
    source.close();
    window.clearTimeout(feed.healthy);
    feed.link = "ended";
    publish(feed);
    if (feed.tries >= MAX_ATTEMPTS) return;
    const wait = backoff(feed.tries++, 2000);
    window.setTimeout(async () => {
      if (feed.users <= 0 || feed.source !== source) return;
      const answer = await askGate();
      // A 403 is a verdict: it stays ended and asks no more.
      if (answer === "not_allowed") return;
      if (answer === "down") {
        if (feed.users > 0 && feed.source === source) endedBy(source);
        return;
      }
      if (feed.users > 0 && feed.source === source) {
        feed.events = [];
        feed.dropped = 0;
        open(project, issue, feed, ended);
      }
    }, wait);
  }
}

const EMPTY = { events: [] as JournalEvent[], link: "connecting" as LogLink, dropped: 0 };

/** The live log of one run; `enabled: false` reads nothing and opens nothing. */
export function useJobLog(project: string, issue: string, enabled = true) {
  const on = Boolean(enabled && project && issue);
  const feed = on ? feedFor(project, issue) : null;
  const { streamEnded } = useWords();

  useEffect(() => {
    if (!on) return;
    // The registry's own entry, not the render's copy: the effect is what holds the connection.
    const f = feedFor(project, issue);
    window.clearTimeout(f.closeTimer);
    f.users += 1;
    if (!f.source) open(project, issue, f, streamEnded);
    return () => {
      f.users -= 1;
      // A short grace, so moving between two views of the same run keeps one connection.
      f.closeTimer = window.setTimeout(() => {
        if (f.users === 0) {
          f.source?.close();
          f.source = null;
          f.events = [];
          f.dropped = 0;
          f.link = "connecting";
          f.tries = 0;
          window.clearTimeout(f.healthy);
          feeds.delete(`${project}#${issue}`);
        }
      }, 4000);
    };
  }, [on, project, issue, streamEnded]);

  return useSyncExternalStore(
    (fn) => {
      if (!feed) return () => {};
      feed.listeners.add(fn);
      return () => feed.listeners.delete(fn);
    },
    () => feed?.snapshot ?? EMPTY,
  );
}
