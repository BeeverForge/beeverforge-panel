// The tech lead on call for this line: what it told the floor, what it asks, the one action it
// proposes, and a box to ask it something. Its conversation is pushed over the floor socket.
import { useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMessages } from "../../live/useLiveQueries";
import { askTechLead, answerQuestion, approveSuggestion } from "../../api/actions";
import { noAnswer, Refusal } from "../../api/http";
import { keys } from "../../api/queries";
import { useMay } from "../../api/useMay";
import type { StagedSuggestion } from "../../api/types";
import { sayNotDone } from "../../app/notDone";
import { Refused } from "../../app/Refused";
import { ago, duration, useNow } from "../../live/clock";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Dictate, DictationSaid } from "../../ui/Dictate";
import { Icon } from "../../ui/Icon";
import { Markdown } from "../../ui/Markdown";
import { AskAgain } from "../board/AskAgain";
import { Waiting } from "./Waiting";
import { toast } from "../../ui/toast";
import { useDictation } from "../../ui/useDictation";
import { Proposal } from "./Proposal";
import { useMayAnswer } from "./techLeadMay";
import { mineOf, threadOf, unsettled, type Asked } from "./thread";
import s from "./line.module.css";

/** A long word does not push the conversation wider than its box. */
const WRAP = { overflowWrap: "anywhere" } as const;

/** Where a lost answer to the tech lead shows whether it was taken. */
const LOOK = "The conversation is read again: one that was taken no longer asks.";

/** The server declined this session the conversation: asking it again from here has one outcome. */
const refusedRead = (error: unknown) => error instanceof Refusal && (error.status === 401 || error.status === 403);

/** `inDrawer`: opened from another of the line's pages (#264), where the drawer is the frame and
 *  its title names the conversation. */
export function TechLead({ project, inDrawer = false }: { project: string; inDrawer?: boolean }) {
  const msgs = useMessages(project);
  const client = useQueryClient();
  const now = useNow();
  // What this person may do here, each by the action it runs (#334). Whoever may do none of it reads the thread.
  const mayAsk = useMay(project, "ask");
  const asks = mayAsk.state === "allowed";
  const mayAnswer = useMayAnswer(project, msgs.data?.pending ?? []);
  const [q, setQ] = useState("");
  const question = useRef<HTMLInputElement>(null);
  const refresh = () => void client.invalidateQueries({ queryKey: keys.messages(project) });
  // What this page asked, and what it was answered, until the server's conversation holds them: an
  // answer takes minutes, and the read after it can fail (#262).
  const [asked, setAsked] = useState<Asked[]>([]);
  const seq = useRef(0);
  const ask = useMutation({
    mutationFn: (a: Asked) => askTechLead(project, a.question),
    onMutate: (a) => {
      setQ("");
      setAsked((list) => [...list, a]);
    },
    onSuccess: (out, a) => setAsked((list) => list.map((it) => (it.id === a.id ? { ...it, answer: { text: out.message ?? "", at: Date.now() } } : it))),
    onError: (e, a) => {
      setAsked((list) => list.filter((it) => it.id !== a.id));
      // The words come back to the box to send again, unless something new was typed meanwhile.
      setQ((typed) => typed || a.question);
      sayNotDone(e, "The tech lead did not take the question", "Asking the tech lead", "The conversation is read again: a question it took is there, with its answer once it has one. Look there before you send it again.", true);
    },
    // The server wrote down what it was asked even when it could not answer.
    onSettled: refresh,
  });
  const answer = useMutation({
    mutationFn: (v: { token: string; answer: string }) => answerQuestion(project, v.token, v.answer),
    onSuccess: (out) => {
      // Only a staged proposal's resolution carries a sentence; a plain question's answer does not.
      toast.ok("Answered", out.message ?? `You answered ${out.answer}.`);
      refresh();
    },
    onError: (e) => {
      sayNotDone(e, "Not answered", "Your answer", LOOK, true);
      if (noAnswer(e)) refresh();
    },
  });
  const approve = useMutation({
    mutationFn: (token: string) => approveSuggestion(project, token),
    onSuccess: (out) => {
      toast.ok("Done", out.message);
      refresh();
    },
    onError: (e) => {
      sayNotDone(e, "Not done", "Your approval", LOOK, true);
      if (noAnswer(e)) refresh();
    },
  });

  const data = msgs.data;
  // The whole conversation the server holds, in time order: a person's turns, the factory's, and
  // each question still waiting for an answer where it was asked. Earlier ones are a scroll away.
  const thread = threadOf(data);
  // Then what this page asked that the server's conversation does not hold yet: it is the newest.
  const mine = mineOf(asked, data);
  // Once the server holds both turns of a question, they are the server's for good.
  const left = unsettled(asked, data);
  if (left.length !== asked.length) setAsked(left);
  // The newest read failed. What is drawn is the last answer, or a frame the stream pushed since;
  // either withdraws this. A refusal is the server's word on this session, so Send goes off with it.
  const refused = msgs.isError && refusedRead(msgs.error);
  // The server's sentence, set in one of ours: its own full stop would be a second one.
  const unread = msgs.isError ? (msgs.error as Error).message.replace(/[.\s]+$/, "") : "";
  const dictation = useDictation(question, { offered: asks && !refused });
  const sug = data?.suggestion;
  const mayApprove = useMay(project, sug?.action ?? "", { card: sug?.issue ?? "" }).state === "allowed";
  // The suggestion is the row it was proposed in; one whose row is no longer in the conversation
  // is still shown, at the end, so a decision the platform waits on is never lost from view.
  const proposedIn = sug?.token ? thread.find((it) => it.kind === "turn" && it.token === sug.token) : undefined;
  const proposal = (sg: StagedSuggestion) => <Proposal suggestion={sg} offered={mayApprove} busy={approve.isPending} onApprove={(token) => approve.mutate(token)} refused={approve.variables === sg.token ? approve.error : null} />;

  // Opens on the newest message and follows new ones, until the reader scrolls back to read.
  const box = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);
  const newest = `${thread.length}:${thread.at(-1)?.ts ?? ""}:${sug?.token ?? ""}:${mine.map((it) => it.key).join()}`;
  useLayoutEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [newest, msgs.isPending]);

  return (
    <section className={s.panel} data-in={inDrawer ? "drawer" : undefined} aria-labelledby={inDrawer ? undefined : "tl-title"}>
      {!inDrawer && (
        <h2 id="tl-title" className={s.panelTitle}>
          Tech lead <Waiting read={msgs} mayAnswer={mayAnswer} />
        </h2>
      )}
      {!data && !mine.length ? (
        msgs.isError ? null : (
          <div className={s.thread} aria-hidden="true">
            <Skeleton w="80%" h={30} />
            <Skeleton w="60%" h={30} />
          </div>
        )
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
          {data && !thread.length && !sug && !mine.length && <li className={s.quiet}>Nothing said yet. It speaks up when a card is picked up, opens a pull request, or stops.</li>}
          {thread.map((it) =>
            it.kind === "turn" ? (
              <li key={it.key} className={s.msg} data-who={it.who}>
                <div style={WRAP}>
                  <Markdown breaks starBold compact>
                    {it.text}
                  </Markdown>
                </div>
                {sug && proposedIn === it && proposal(sug)}
                <time title={it.ts}>{ago(it.ts, now)}</time>
              </li>
            ) : (
              <li key={it.key} className={s.pending}>
                <div style={WRAP}>
                  <Markdown breaks starBold compact>
                    {it.question.text ?? ""}
                  </Markdown>
                </div>
                {mayAnswer(it.question) && (
                  <div className={s.askRow}>
                    {(it.question.options ?? []).map((o) => (
                      <Button key={o.key} size="sm" busy={answer.isPending && answer.variables?.answer === o.key} onClick={() => answer.mutate({ token: it.question.token ?? "", answer: o.key ?? "" })}>
                        {o.key} · {o.label}
                      </Button>
                    ))}
                  </div>
                )}
                <Refused error={answer.variables?.token === it.question.token ? answer.error : null} />
              </li>
            ),
          )}
          {sug && !proposedIn && <li className={s.pending}>{proposal(sug)}</li>}
          {mine.map((it) =>
            it.kind === "turn" ? (
              <li key={it.key} className={s.msg} data-who={it.who}>
                <div style={WRAP}>
                  <Markdown breaks starBold compact>
                    {it.text}
                  </Markdown>
                </div>
                <time title={it.ts}>{ago(it.ts, now)}</time>
              </li>
            ) : (
              <li key={it.key} className={s.working} data-who="tl">
                <span className={s.dotSpin} aria-hidden="true" />
                <span>
                  The tech lead is reading the repository to answer — an answer takes minutes.
                  {/* Ticks every second: not repeated to a screen reader, which heard the sentence.
                      The page's clock ticks once a second, so it can be behind the moment of asking. */}
                  <span aria-hidden="true"> {duration(Math.max(0, now - it.at))} so far.</span>
                </span>
              </li>
            ),
          )}
        </ol>
      )}
      {msgs.isError && (
        <Note tone="alarm" icon="alert">
          {refused ? (
            <>
              This session may not read this conversation — {unread}. Send is off until it may{data ? "; what is above is the last thing this page was shown" : ""}.
            </>
          ) : data ? (
            <>This conversation could not be read again — {unread}. What is above may be old.</>
          ) : (
            <>The tech lead's conversation could not be read — {unread}.</>
          )}
          {inDrawer && <AskAgain read={msgs} />}
        </Note>
      )}
      <form
        className={s.askBox}
        onSubmit={(e) => {
          e.preventDefault();
          if (!q.trim() || refused || !asks) return;
          dictation.end();
          ask.mutate({ id: ++seq.current, question: q.trim(), at: Date.now(), before: data });
        }}
      >
        <label htmlFor="tl-ask" className="sr-only">
          Ask the tech lead
        </label>
        {/* For whoever may not ask it stays in its place and in the tab order, with what was typed in it, and
            says why: the thread above is theirs to read, and nothing else would say that asking is not. */}
        <input
          id="tl-ask"
          ref={question}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ask about this line…"
          autoComplete="off"
          disabled={refused}
          readOnly={!asks}
          aria-disabled={!asks || undefined}
          aria-busy={mayAsk.state === "unknown" || undefined}
          aria-describedby={mayAsk.state === "refused" ? "tl-ask-refused" : undefined}
        />
        {asks && !refused && <Dictate dictation={dictation} />}
        <button type="submit" aria-label="Ask" disabled={refused || !asks || !q.trim() || ask.isPending}>
          {ask.isPending ? <span className={s.dotSpin} /> : <Icon name="send" size={14} />}
        </button>
      </form>
      <DictationSaid dictation={dictation} />
      <Refused error={ask.error} />
      {mayAsk.state === "refused" && (
        <p id="tl-ask-refused" className={s.askRefused}>
          {mayAsk.why ?? "The server does not let you ask the tech lead, and gave no reason."}
        </p>
      )}
    </section>
  );
}
