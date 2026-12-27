import { QueryClient } from "@tanstack/react-query";
import { isGatewayFailure, Refusal, Unanswered } from "../api/http";

/** A gateway that answered 502, 503 or 504 is asked again this many times. With the delays below
 *  that is 0.8 + 1.6 + 3.2 + 6.4 + 8 + 8 = 28 s of waiting: enough for a core that restarts or a
 *  connection lost on the way (#62), short enough that a gateway that stays down is then said to
 *  have failed, on the page, rather than waited on for ever. */
const GATEWAY_RETRIES = 6;

/** Reads only: mutations are never retried by the client, so a write is not sent twice by itself,
 *  and a refusal the server means (401, 403, 404, 409 and the other 4xx) is not asked again. */
export const retryRead = (count: number, error: unknown) => {
  // Each try of a read nobody answers lasts its whole limit, so its own limit says how many there are
  // (`limits.ts`): two of 30 s or of a minute, one of 2 minutes. A person is told at the first (#344).
  if (error instanceof Unanswered) return count < error.again;
  return isGatewayFailure(error) ? count < GATEWAY_RETRIES : !(error instanceof Refusal) && count < 2;
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Streams invalidate what changes; a read is otherwise trusted for a few seconds.
      staleTime: 5_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: true,
      // A refusal is the server's answer, not a hiccup: asking again changes nothing. A gateway's
      // failure is not the server's answer.
      retry: retryRead,
      retryDelay: (n) => Math.min(8000, 800 * 2 ** n),
    },
  },
});
