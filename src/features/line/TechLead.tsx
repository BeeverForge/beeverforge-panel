// The tech lead on call for this line: what it told the floor, what it asks, the one action it
// proposes, and a box to ask it something. Its conversation is pushed over the floor socket.
import { useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMessages } from "../../live/useLiveQueries";
import { askTechLead, answerQuestion, approveSuggestion } from "../../api/actions";
import { keys } from "../../api/queries";
import type { StagedSuggestion } from "../../api/types";
import { ago, useNow } from "../../live/clock";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { toast } from "../../ui/toast";
import { threadOf } from "./thread";
import s from "./line.module.css";

/** A turn is drawn as it was written: a line break is a line break, and a long word does not push
 *  the conversation wider than its box. */
const AS_WRITTEN = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } as const;

export function TechLead({ project }: { project: string }) {
  const msgs = useMessages(project);
  const client = useQueryClient();
  const now = useNow();
  const [q, setQ] = useState("");
  const refresh = () => void client.invalidateQueries({ queryKey: keys.messages(project) });
  const ask = useMutation({
    mutationFn: (question: string) => askTechLead(project, question),
    onSuccess: () => {
      setQ("");
      refresh();
    },
    onError: (e) => toast.alarm("The tech lead did not take the question", (e as Error).message),
  });
  const answer = useMutation({
    mutationFn: (v: { token: string; answer: string }) => answerQuestion(project, v.token, v.answer),
    onSuccess: (out) => {
      // Only a staged proposal's resolution carries a sentence; a plain question's answer does not.
      toast.ok("Answered", out.message ?? `You answered ${out.answer}.`);
      refresh();
    },
    onError: (e) => toast.alarm("Not answered", (e as Error).message),
  });
  const approve = useMutation({
    mutationFn: (token: string) => approveSuggestion(project, token),
    onSuccess: (out) => {
      toast.ok("Done", out.message);
      refresh();
    },
    onError: (e) => toast.alarm("Not done", (e as Error).message),
  });

  const data = msgs.data;
  // The whole conversation the server holds, in time order: a person's turns, the factory's, and
  // each question still waiting for an answer where it was asked. Earlier ones are a scroll away.
  const thread = threadOf(data);
  const sug = data?.suggestion;
  // The suggestion is the row it was proposed in; one whose row is no longer in the conversation
  // is still shown, at the end, so a decision the platform waits on is never lost from view.
  const proposedIn = sug?.token ? thread.find((it) => it.kind === "turn" && it.token === sug.token) : undefined;
  const proposal = (sg: StagedSuggestion) => (
    <div className={s.proposal}>
      <span>
        It proposes: <b>{sg.labels?.action ?? sg.action}</b> {sg.labels?.issue ?? (sg.issue ? `#${sg.issue}` : "")}
      </span>
      {sg.live === false ? (
        <span className={s.quiet}>{sg.reason}</span>
      ) : (
        <div className={s.askRow}>
          <Button size="sm" tier="primary" icon="play" busy={approve.isPending} onClick={() => approve.mutate(sg.token ?? "")}>
            Do it
          </Button>
        </div>
      )}
    </div>
  );

  // Opens on the newest message and follows new ones, until the reader scrolls back to read.
  const box = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);
  const newest = `${thread.length}:${thread.at(-1)?.ts ?? ""}:${sug?.token ?? ""}`;
  useLayoutEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [newest, msgs.isPending]);

  return (
    <section className={s.panel} aria-labelledby="tl-title">
      <h2 id="tl-title" className={s.panelTitle}>
        Tech lead
      </h2>
      {msgs.isPending ? (
        <div className={s.thread} aria-hidden="true">
          <Skeleton w="80%" h={30} />
          <Skeleton w="60%" h={30} />
        </div>
      ) : msgs.isError && !data ? (
        <Note tone="alarm" icon="alert">
          The tech lead's conversation could not be read. {(msgs.error as Error).message}
        </Note>
      ) : (
        <ol
          ref={box}
          className={s.thread}
          aria-live="polite"
          aria-label="The tech lead's conversation"
          // A scrolling region a keyboard user must be able to reach and scroll (WCAG 2.1.1).
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
        >
          {!thread.length && !sug && <li className={s.quiet}>Nothing said yet. It speaks up when a card is picked up, opens a pull request, or stops.</li>}
          {thread.map((it) =>
            it.kind === "turn" ? (
              <li key={it.key} className={s.msg} data-who={it.who}>
                <span style={AS_WRITTEN}>{it.text}</span>
                {sug && proposedIn === it && proposal(sug)}
                <time title={it.ts}>{ago(it.ts, now)}</time>
              </li>
            ) : (
              <li key={it.key} className={s.pending}>
                <span style={AS_WRITTEN}>{it.question.text}</span>
                <div className={s.askRow}>
                  {(it.question.options ?? []).map((o) => (
                    <Button key={o.key} size="sm" busy={answer.isPending && answer.variables?.answer === o.key} onClick={() => answer.mutate({ token: it.question.token ?? "", answer: o.key ?? "" })}>
                      {o.key} · {o.label}
                    </Button>
                  ))}
                </div>
              </li>
            ),
          )}
          {sug && !proposedIn && <li className={s.pending}>{proposal(sug)}</li>}
        </ol>
      )}
      <form
        className={s.askBox}
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) ask.mutate(q.trim());
        }}
      >
        <label htmlFor="tl-ask" className="sr-only">
          Ask the tech lead
        </label>
        <input id="tl-ask" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about this line…" autoComplete="off" />
        <button type="submit" aria-label="Ask" disabled={!q.trim() || ask.isPending}>
          {ask.isPending ? <span className={s.dotSpin} /> : <Icon name="send" size={14} />}
        </button>
      </form>
    </section>
  );
}
