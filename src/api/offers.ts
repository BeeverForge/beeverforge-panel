// What this deployment does not offer (`not_offered` of `/api/v1/whoami`, #364), and so what no page draws. `useOffers`
// is the one place that decides it: `offers("preview")` is asked before anything of a preview is drawn or read.
//
// IT SAYS NOTHING OF WHAT A PERSON MAY DO. A control that is offered asks `useMay` too, and the API answers whoever may
// ask for one that is not. The keys are the vocabulary's (`scripts/offers.test.ts` holds each to a place that asks for
// it), and a key the vocabulary does not have is ignored. A core up to 0.4.3 says none of this: all is offered, as it is
// until `whoami` answers, which is before any page is drawn.
import { createContext, useContext } from "react";
import type { WhoamiRead } from "./types";
import type { Words } from "./words";

export interface Offers {
  offers: (feature: string) => boolean;
  /** The sentence for people who cannot run a command on the server, or null where commands are offered. */
  shell: string | null;
  /** A sentence of the server's as it is drawn here: without the command it names, where `shell` is said instead of
   *  it, or nothing with `aside`: for a command that puts nothing right, or beside a sentence that said it. */
  said: (text: string, aside?: boolean) => string;
}

type Said = Pick<WhoamiRead, "not_offered" | "shell_remedy"> | undefined;
const listed = (who: Said) => (Array.isArray(who?.not_offered) ? who.not_offered : []);

// WHAT READS A COMMAND IN A SENTENCE IS LOADED ONLY WHERE THE SERVER LEAVES COMMANDS OUT: no other deployment needs it, and
// the first load has no room for what most never use. `whoami` is not answered before it has come (`q.whoami`), and no
// page is drawn before that, so none draws a sentence without it. Where it cannot be had, a sentence is as it was sent.
let withoutCommands = (text: string, _instead: string) => text;
export async function readyFor<T extends Said>(who: T): Promise<T> {
  if (listed(who).includes("shell_remedy")) await import("./commands").then((m) => void ({ withoutCommands } = m), () => {});
  return who;
}

export function offersOf(words: Pick<Words, "notOffered">, who: Said): Offers {
  const gone = new Set(listed(who).filter((key) => words.notOffered.has(key)));
  const offers = (feature: string) => !gone.has(feature);
  const shell = offers("shell_remedy") ? null : (who?.shell_remedy ?? "").trim();
  return { offers, shell, said: (text, aside = false) => (shell === null ? text : withoutCommands(text, aside ? "" : shell)) };
}

/** The server's refusals are made where no page is (`http.ts`): `WordsGate` says how each is worded here. */
let refusal: (text: string) => string = (text) => text;
export const wordRefusals = (said: typeof refusal) => void (refusal = said);
export const refusedWith = (text: string) => refusal(text);

const told = new Set<string>();
/** Says once, to whoever runs this, that the server left out a feature its own vocabulary does not have. */
export function sayUnknown(words: Pick<Words, "notOffered">, who: Said) {
  for (const key of listed(who)) {
    if (words.notOffered.has(key) || told.has(key)) continue;
    told.add(key);
    console.warn(`The server says this deployment does not offer ${JSON.stringify(key)}, which its vocabulary does not have: ignored.`);
  }
}

/** Given by `WordsGate`. Without it all is offered. */
export const OffersContext = createContext<Offers>(offersOf({ notOffered: new Set() }, undefined));
export const useOffers = () => useContext(OffersContext);
