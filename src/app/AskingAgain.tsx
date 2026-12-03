// While a read answered by a gateway (502, 503, 504) is being asked again, the page that wanted it
// has nothing yet. That is said here, with the sentence the gateway gave, so it is never taken for
// a page with nothing to show (#62). It ends with the read: the next answer, or the page's own
// note once the reads are given up.
import { useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isGatewayFailure, type Refusal } from "../api/http";
import { Icon } from "../ui/Icon";
import s from "./shell.module.css";

/** The gateway failure of a read somebody is looking at that is about to be asked again. */
function useGatewayFailure(): Refusal | null {
  const cache = useQueryClient().getQueryCache();
  return useSyncExternalStore(
    (notify) => cache.subscribe(notify),
    () => {
      for (const query of cache.getAll()) {
        const { fetchStatus, fetchFailureReason: why } = query.state;
        // A read in error is no longer asked again: its page says so itself.
        if (fetchStatus !== "idle" && query.getObserversCount() > 0 && isGatewayFailure(why)) return why;
      }
      return null;
    },
  );
}

export function AskingAgain() {
  const failure = useGatewayFailure();
  if (!failure) return null;
  // A gateway with nothing to say reads as the status alone, not as the status said twice.
  const said = failure.message === `the API answered ${failure.status}` ? "" : `: ${failure.message}`;
  return (
    <div className={s.asking} role="status">
      <Icon name="alert" size={15} />
      <span>
        The API answered {failure.status}
        {said} — asking again.
      </span>
    </div>
  );
}
