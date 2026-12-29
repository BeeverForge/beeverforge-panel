// THE ONE SOURCE OF PERMISSION (#329, #330): what the server says this person may do, on a project and
// on a card of it (`/api/v1/may`). A control that changes something asks here and is drawn on "allowed"
// alone. No role is named and no list of actions is kept in the panel: the core decides, and refuses
// by its own rule whatever is pressed.
import { useQueries, useQuery, useQueryClient, type Query, type QueryClient } from "@tanstack/react-query";
import { keys, q } from "./queries";
import { useScope } from "./scope";
import type { MayRead, WhoamiRead } from "./types";

export type May =
  /** `stepUp`: whether the server may ask this person to prove it is them again before it counts; absent
   *  where nobody said, on a core that does not serve the answer. */
  | { state: "allowed"; stepUp?: boolean; unsaid?: true }
  /** `why` is the server's sentence, and absent where it gave none. */
  | { state: "refused"; why?: string; unsaid?: true }
  /** Not answered: it is being read, or the server said nothing of this action. */
  | { state: "unknown"; unsaid?: true }
  /** Who this is, what the server serves or the answer could not be read. `retry` asks for all three. */
  | { state: "failed"; retry: () => void; unsaid?: undefined };
// `unsaid`: THE SERVER WAS ASKED AND SAYS NOTHING OF THIS ACTION, for it is older than its answer to it, so the
// state is the panel's own. What an older core needs in the answer's place hangs on this alone, wherever it is.

const nothingStands = (state: { data?: unknown; errorUpdateCount: number }) => state.data === undefined && state.errorUpdateCount > 0;

/** Whether a cached read is one the answer is made of. `whoami` is not among them: its failure is said
 *  by `WhoUnread`. */
export const isMayRead = (query: Query) => query.queryKey[0] === keys.version[0] || query.queryKey[0] === "may";

/** Such a read that failed and has nothing earlier to stand on. Counted, and not its error alone: asked
 *  again, a read with no answer goes back to pending and forgets that it failed. One that is no longer
 *  asked for, on a core that turned out not to serve it, is nobody's to miss. */
export const isMayUnread = (query: Query) => isMayRead(query) && nothingStands(query.state) && !query.isDisabled();

/** Asks again who this is, what the server serves, and each read of the answer that failed. What it
 *  serves is asked though it was read: the core may have been replaced since by one without the answer,
 *  whose 404 would come back at every press. The person asks; nothing does on a clock. An answer for
 *  somebody the page no longer has is left under their key. */
export const readMayAgain = (client: QueryClient) =>
  Promise.all([
    client.refetchQueries({ queryKey: keys.whoami, type: "active" }),
    client.refetchQueries({ type: "active", predicate: (query) => query.queryKey[0] === keys.version[0] || isMayUnread(query) }),
  ]);

/** Whom an answer is about: another person, or the same one with other areas or roles, is asked for anew. */
const whoIs = (me: WhoamiRead | undefined) => (me ? JSON.stringify([me.id, me.scopes, me.roles, me.projects]) : "");

/** Whether the server marks this action as one that changes nothing. */
export const isRead = (answer: MayRead | undefined, action: string) => answer?.actions?.[action]?.reads === true;

function decided(answer: MayRead, action: string): May {
  const row = answer.actions?.[action];
  if (row?.allowed === true) return { state: "allowed", stepUp: row.step_up === true };
  if (row?.allowed === false) return { state: "refused", ...(row.why ? { why: row.why } : {}) };
  return { state: "unknown", unsaid: true };
}

/** What every answer rests on: who asks, and whether the server says at all what they may do. `before` is what
 *  is known with no answer of the server's to any action, and undefined where such an answer is what says. */
function useGround(asks = true) {
  const client = useQueryClient();
  const scope = useScope();
  const who = whoIs(useQuery(q.whoami()).data);
  const version = useQuery({ ...q.version({ productOnly: scope.productOnly }), enabled: asks && scope.known });
  const reads = version.data?.reads ?? [];
  const served = scope.known && reads.includes("may");
  const failed: May = { state: "failed", retry: () => void readMayAgain(client) };
  const before = (): May | undefined => {
    if (scope.unread) return failed;
    if (!scope.known) return { state: "unknown" };
    if (!version.data) return nothingStands(version) ? failed : { state: "unknown" };
    if (served) return undefined;
    // An older core, and the rule from before the panel could ask. A credential for the product area alone is
    // offered nothing: a board is only its to read. Its room is another matter (`roomMay.ts`).
    if (scope.productOnly) return { state: "refused", unsaid: true };
    // What anybody else presses is refused there.
    return { state: "allowed", unsaid: true };
  };
  return { who, reads, served, failed, before: before() };
}

/** Whether this person may do `action`, a name of the core's catalogue, on `project`; with no project,
 *  one that acts on none. "unknown" and "failed" are never drawn as "allowed".
 *
 *  Give `card` for a control on one card. It costs a read of its own, and a call to the tracker, only for
 *  an action whose answer depends on the card. */
export const useMay = (project: string | undefined, action: string, { card = "" }: { card?: string } = {}): May => useMayOfCards(project, action, [card])(card);

/** `useMay` of one action on each of several cards, for a list that offers it on every row (For you, #335): what
 *  it answers of a card of `cards`, "" for a row that names none. One read of the project, and one of each card
 *  only where the answer depends on it. */
export function useMayOfCards(project: string | undefined, action: string, cards: string[]): (card: string) => May {
  const may = useAnswers(
    project,
    cards.map((card) => ({ action, card })),
  );
  return (card) => may({ action, card });
}

/** `useMay` of each of `all`, things that name an action of their own and the card it is on, as the tech lead's
 *  questions do (#334). A card the server has no answer of (`q.mayOfNamed`) leaves the action's own to stand, as
 *  for one that names no card: nobody loses what they may do because of a card that is gone, and what they press
 *  the core still decides. `atMost` cards are asked about, and what is on another is "unknown". */
export function useMayOfEach<T>(project: string, action: (one: T) => string, card: (one: T) => string, all: T[], atMost = Infinity): (one: T) => May {
  const on = (one: T) => ({ action: action(one), card: card(one) });
  const may = useAnswers(project, all.map(on), { named: true, atMost });
  return (one) => may(on(one));
}

interface Asked {
  action: string;
  card: string;
}

/** What both of them ask: the project once, and each card that an action of `all` depends on, which with `named`
 *  may be one the server has no answer of. */
function useAnswers(project: string | undefined, all: Asked[], { named = false, atMost = Infinity } = {}): (one: Asked) => May {
  const { who, reads, served, failed, before } = useGround();
  const answer = useQuery({ ...q.may({ project, who }), enabled: served });
  const depends = ({ action, card }: Asked) => Boolean(card) && answer.data?.actions?.[action]?.per_card === true;
  const cards = [...new Set(all.filter(depends).map(({ card }) => card))].slice(0, atMost);
  const enabled = served && reads.includes("may_card");
  const onCards = useQueries({ queries: cards.map((card) => (named ? { ...q.mayOfNamed({ project, card, who }), enabled } : { ...q.may({ project, card, who }), enabled })) });
  return (one) => {
    if (before) return before;
    if (!answer.data) return nothingStands(answer) ? failed : { state: "unknown" };
    const onCard = depends(one) ? onCards[cards.indexOf(one.card)] : null;
    if (onCard?.data) return decided(onCard.data, one.action);
    if (onCard === null || onCard?.data === null) return decided(answer.data, one.action);
    return onCard && nothingStands(onCard) ? failed : { state: "unknown" };
  };
}

/** Whether to draw a control that does `action`: only once the server has said that this person may, so
 *  none flashes up for one that may not, and none is offered on a guess (#302). */
export const useAllowed = (project: string, action: string, on?: { card?: string }): boolean => useMay(project, action, on).state === "allowed";

/** Every role the server says this person holds on `project`, by its own names and in its order, for the one
 *  place that shows them (#339). Undefined where it named none: while it is asked, when it could not be read,
 *  and on a core that does not serve the answer. With `asks` false it is what is known, and nothing is asked. */
export function useRoles(project: string, asks = true): string[] | undefined {
  const { who, served, before } = useGround(asks);
  const roles = useQuery({ ...q.may({ project, who }), enabled: asks && served }).data?.roles;
  return !before && roles?.length ? roles : undefined;
}

/** Those of `projects` on which `useMay` answers "allowed", for one place that offers an action on many (the
 *  find box, #337). One read for each, the one its own page keeps; with no project nothing is asked. */
export function useMayOn(projects: string[], action: string): string[] {
  const { who, served, before } = useGround(projects.length > 0);
  const answers = useQueries({ queries: projects.map((project) => ({ ...q.may({ project, who }), enabled: served })) });
  return projects.filter((_, i) => {
    const answer = answers[i]?.data;
    return (before ?? (answer && decided(answer, action)))?.state === "allowed";
  });
}
