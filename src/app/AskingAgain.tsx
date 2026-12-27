// While a read answered by a gateway (502, 503, 504), or by nobody in the time it is given (#344), is
// being asked again, the page that wanted it has nothing yet. That is said here, with the sentence the
// gateway gave, so it is never taken for a page with nothing to show (#62). It ends with the read: the
// next answer, or the page's own note once the reads are given up. A read nobody answered is then
// offered again here, one button for every part of the page that has none.
import { useSyncExternalStore } from "react";
import { type Query, useQueryClient } from "@tanstack/react-query";
import { isGatewayFailure, Unanswered, type Refusal } from "../api/http";
import { isMayRead } from "../api/useMay";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { capitalise } from "../ui/text";
import s from "./shell.module.css";

/** The failure of a read somebody is looking at that is about to be asked again. */
function failing(query: Query): Refusal | Unanswered | null {
  const { fetchStatus, fetchFailureReason: why } = query.state;
  // A read in error is no longer asked again: its page says so itself.
  return fetchStatus !== "idle" && (isGatewayFailure(why) || why instanceof Unanswered) ? why : null;
}

/** The failure of a read nobody answered, given up. */
const givenUp = ({ state }: Query): Unanswered | null => (state.fetchStatus === "idle" && state.status === "error" && state.error instanceof Unanswered ? state.error : null);

/** The first thing `of` says of a read somebody on the page is looking at. */
export function useFailure<T>(of: (query: Query) => T | null): T | null {
  const cache = useQueryClient().getQueryCache();
  return useSyncExternalStore(
    (notify) => cache.subscribe(notify),
    () => {
      for (const query of cache.getAll()) {
        const why = query.getObserversCount() > 0 ? of(query) : null;
        if (why) return why;
      }
      return null;
    },
  );
}

export function AskingAgain() {
  const client = useQueryClient();
  const failure = useFailure(failing);
  // What a person may do is said by name, with a button of its own (`MayUnread`).
  const lost = useFailure((query) => (isMayRead(query) ? null : givenUp(query)));
  if (failure instanceof Unanswered) return <Asking>{capitalise(failure.why)}. Asking again.</Asking>;
  if (failure) {
    // A gateway with nothing to say reads as the status alone, not as the status said twice.
    const said = failure.message === `the API answered ${failure.status}` ? "" : `: ${failure.message}`;
    return (
      <Asking>
        The API answered {failure.status}
        {said} — asking again.
      </Asking>
    );
  }
  if (!lost) return null;
  return (
    <Asking>
      {capitalise(lost.why)}, so a part of this page could not be read.{" "}
      <Button size="sm" onClick={() => void client.refetchQueries({ type: "active", predicate: (query) => givenUp(query) !== null })}>
        Ask again
      </Button>
    </Asking>
  );
}

function Asking({ children }: { children: React.ReactNode }) {
  return (
    <div className={s.asking} role="status">
      <Icon name="alert" size={15} />
      <span>{children}</span>
    </div>
  );
}
