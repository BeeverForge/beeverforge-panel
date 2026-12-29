// What the page says of the floor when its newest read of the floor failed. The verdict the server
// gave before is not this page's to repeat: after a refusal it was given to somebody else, and
// after a failure nothing here is current (#64). Both quote what the server said.
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { signOutOf } from "../api/deployment";
import { q } from "../api/queries";
import type { FloorRead } from "../api/types";

export interface Heard {
  word: "Refused" | "Unknown";
  /** `warn` for a refusal, the same `unknown` the page draws before it has heard anything. */
  level: "warn" | "unknown";
  clause: string;
  /** The server's own sentence, and for an unreachable API the last verdict it gave. */
  detail: string;
  refused: boolean;
}

const status = (error: unknown) => (error as { status?: unknown } | null)?.status;

export function heardOf(error: unknown, kept: FloorRead | undefined, who: string | undefined, signOut: string | undefined): Heard {
  const said = error instanceof Error && error.message ? error.message : "no answer";
  if (status(error) === 401 || status(error) === 403) {
    return {
      word: "Refused",
      level: "warn",
      clause: `${who ? `this browser is signed in as ${who}, which` : "this session"} may not read the floor — ${signOut ? `${signOut.toLowerCase()} (top right) to use another identity` : "reload and present a credential that may"}`,
      detail: said,
      refused: true,
    };
  }
  return {
    word: "Unknown",
    level: "unknown",
    clause: "this page could not reach its own API — nothing here is current",
    detail: kept?.word && kept.clause ? `${said.replace(/[.\s]+$/, "")}. The last answer said: ${kept.word} — ${kept.clause}.` : said,
    refused: false,
  };
}

/** The refusal or failure standing in for a floor verdict, or null while the newest read answered. */
export function useFloorHeard(floor: Pick<UseQueryResult<FloorRead>, "error" | "data" | "isError">): Heard | null {
  const me = useQuery(q.whoami());
  if (!floor.isError) return null;
  const who = (me.data?.display ?? me.data?.id) as string | null | undefined;
  return heardOf(floor.error, floor.data, who || undefined, me.data?.logout ? signOutOf(me.data) : undefined);
}
