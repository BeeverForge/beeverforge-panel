// What an opened requirement says: why it is wanted, what must be true and whether a card delivered
// it, what is out of scope, the questions it still leaves open and the decisions taken while it was
// built. All of it is the core's `product_requirement`, one requirement read whole; the list's row
// carries none of it (#242).
//
// A PART THAT IS EMPTY, ONE THAT WAS NOT SENT AND A READ THAT FAILED ARE THREE THINGS, each said as
// itself: "no decision is recorded" is an answer about the product, and only the read can give it.
import type { ReactNode } from "react";
import { isGatewayFailure, Refusal } from "../../api/http";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Markdown } from "../../ui/Markdown";
import type { Criterion } from "./requirements";
import type { useWhole } from "./whole";
import s from "./requirements.module.css";

export function RequirementText({ read }: { read: ReturnType<typeof useWhole> }) {
  const one = read.data?.data;
  if (read.isPending) return <Loading />;
  if (!one) return <Unread error={read.error} said={read.data?.message} busy={read.isFetching} onAgain={() => void read.refetch()} />;
  return (
    <div className={s.text}>
      {read.isError && (
        <Note tone="alarm" icon="alert">
          This requirement could not be read just now — what is shown is what was last read, and it may have changed ({read.error.message}).
        </Note>
      )}
      {!!one.gaps?.length && (
        <Note tone="alarm" icon="alert">
          Part of this could not be read: {one.gaps.join("; ")}.
        </Note>
      )}
      <div className={s.part}>
        <h2>Why</h2>
        {one.why ? <Markdown compact>{one.why}</Markdown> : <p className={s.none}>{one.why === undefined ? NOT_SENT : "No reason is written down."}</p>}
      </div>
      <Part title="What must be true" items={one.criteria} none="Nothing is written down as what must be true.">
        {(c) => (
          <>
            <Markdown compact>{c.text}</Markdown>
            <p className={s.met} data-met={c.met ?? undefined}>
              {metWords(c, one.cards === null)}
            </p>
          </>
        )}
      </Part>
      <Part title="Out of scope" items={one.out_of_scope} none="Nothing is said to be out of scope.">
        {(text) => <Markdown compact>{text}</Markdown>}
      </Part>
      <Part title="Open questions" items={one.questions} none="No question is open.">
        {(text) => <Markdown compact>{text}</Markdown>}
      </Part>
      {!!one.answered_questions?.length && (
        <Part title="Answered questions" items={one.answered_questions} none="">
          {(text) => <Markdown compact>{text}</Markdown>}
        </Part>
      )}
      <Part title="Decisions" items={one.decisions} none="No decision is recorded.">
        {(d) => (
          <>
            <Markdown compact>{d.text}</Markdown>
            <p className={s.meta}>{[d.date || "no date recorded", d.who || "nobody recorded as deciding it"].join(" · ")}</p>
          </>
        )}
      </Part>
    </div>
  );
}

const NOT_SENT = "The server did not send this part, so whether there is any is not known.";

/** Whether a criterion is met, from the server's three answers: no card carrying it and a board that
 *  could not be read are both `null`, and only the second is a thing nobody knows. */
const metWords = (c: Criterion, boardUnread: boolean) =>
  c.met === true ? "Delivered" : c.met === false ? "On a card, not delivered yet" : boardUnread ? "Not known: the board could not be read" : "No card carries it";

function Part<T>({ title, items, none, children }: { title: string; items: T[] | undefined; none: string; children: (item: T) => ReactNode }) {
  return (
    <div className={s.part}>
      <h2>{title}</h2>
      {!items ? (
        <p className={s.none}>{NOT_SENT}</p>
      ) : !items.length ? (
        <p className={s.none}>{none}</p>
      ) : (
        <ul className={s.items}>
          {items.map((item, i) => (
            <li key={i}>{children(item)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className={s.text}>
      <span className="sr-only" role="status">
        Reading what it says…
      </span>
      <Skeleton w="30%" h={14} />
      <Skeleton w="100%" h={36} />
      <Skeleton w="30%" h={14} />
      <Skeleton w="100%" h={54} />
    </div>
  );
}

/** Its header and its cards stand from the list; what it says does not, and that is what is said. */
function Unread({ error, said, busy, onAgain }: { error: Error | null; said?: string; busy: boolean; onAgain: () => void }) {
  const refused = error instanceof Refusal && !isGatewayFailure(error);
  const why = error?.message || said || "it did not say why";
  return (
    <div className={s.text}>
      <Note tone="alarm" icon="alert">
        {refused
          ? `The server refused to read this requirement: ${why}`
          : `Its text, decisions and open questions could not be read — this is not evidence that it has none (${why}).`}
      </Note>
      <div>
        <Button size="sm" icon="refresh" busy={busy} onClick={onAgain}>
          Read it again
        </Button>
      </div>
    </div>
  );
}
