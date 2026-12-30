// The words the server owns: the line's stations, the states a job is reported in, why one needs a
// person, what a board column is for, how a run ended. Read from `/api/v1/vocabulary` when the page
// opens and never spelled here — `scripts/server-words.test.ts` holds the source to the core's own
// lists.
import { createContext, useContext } from "react";
import type { components } from "./generated/openapi";

export type VocabularyRead = components["schemas"]["VocabularyRead"];

export interface Station {
  key: string;
  label: string;
  what: string;
  /** A single-agent line has no planner, and so no station for one (ADR-0014). */
  twoStageOnly: boolean;
}

export interface StateWord {
  /** The station the state stands at; `null` for one that says nothing about position. */
  station: string | null;
  /** What it means, in a sentence a newcomer can read. */
  now: string;
  pastTheMerge: boolean;
  /** The word for a run that finished in it, when it has one of its own. */
  ended: string | null;
}

export interface Words {
  brand: string;
  /** In the line's order. */
  stations: Station[];
  states: ReadonlyMap<string, StateWord>;
  /** Why a job needs a person, by kind. */
  needs: ReadonlyMap<string, string>;
  /** What a board column is for, by its stage. */
  stages: ReadonlyMap<string, string>;
  deploys: ReadonlyMap<string, string>;
  gate: ReadonlyMap<string, { label: string; doing: string }>;
  /** The states in which a live job wants a person. */
  attention: ReadonlySet<string>;
  /** The name of the event a stream sends when the server ends it. */
  streamEnded: string;
  /** What each status of a requirement means and allows, in the order a list is read. */
  requirementStatuses: ReadonlyMap<string, RequirementStatusWord>;
  /** The arms a ticket's cost is compared by, in the server's order. EMPTY ON A CORE UP TO 0.4.3, which names none (#41). */
  arms: readonly KnowledgeArm[];
  /** The features a deployment may leave out (`useOffers`). None, by a core up to 0.4.3. */
  notOffered: ReadonlySet<string>;
}

/** One arm of the knowledge map's comparison: which tickets ran with the map, and which without. */
export interface KnowledgeArm {
  /** What a task's `knowledge` says; the baseline's tasks say nothing there. */
  key: string;
  label: string;
  /** What it says about a ticket. */
  what: string;
  /** `treatment`, `control` or `baseline`. The control of a comparison is the first one that has tickets. */
  part: string;
}

export interface RequirementStatusWord {
  /** What the status says about the requirement, as a clause. */
  meaning: string;
  /** What it allows, in words. */
  allows: string;
  /** The acts it allows, by the action catalogue's names (`product_accept`, `product_drop`, `product_break_down`). */
  acts: readonly string[];
}

/** The vocabulary as the panel reads it. A part the server left out is an error by name: a screen
 *  drawn without its words would say less than the factory knows. */
export function readWords(read: VocabularyRead | null | undefined): Words {
  const missing: string[] = [];
  const text = (name: string, value: string | null | undefined) => {
    if (!value) missing.push(name);
    return value ?? "";
  };
  function rows<R extends { key?: string | null }, T>(name: string, list: R[] | null | undefined, row: (r: R, key: string) => T): [string, T][] {
    if (!list?.length) missing.push(name);
    return (list ?? []).map((r) => {
      const key = text(`a key in ${name}`, r.key);
      return [key, row(r, key)];
    });
  }

  const stations = rows("stations", read?.stations, (s, key) => ({
    key,
    label: text(`the label of station ${key}`, s.label),
    what: s.what ?? "",
    twoStageOnly: Boolean(s.two_stage_only),
  }));
  const words: Words = {
    brand: text("brand", read?.brand),
    stations: stations.map(([, s]) => s),
    states: new Map(
      rows("states", read?.states, (s, key) => ({
        station: s.station ?? null,
        now: text(`the sentence of state ${key}`, s.now),
        pastTheMerge: Boolean(s.past_the_merge),
        ended: s.ended ?? null,
      })),
    ),
    needs: new Map(rows("needs", read?.needs, (n, key) => text(`the label of need ${key}`, n.label))),
    stages: new Map(rows("board_stages", read?.board_stages, (b, key) => text(`the meaning of stage ${key}`, b.meaning))),
    deploys: new Map(rows("deploys", read?.deploys, (d, key) => text(`the word for deploy ${key}`, d.word))),
    gate: new Map(
      rows("gate_answers", read?.gate_answers, (a, key) => ({
        label: text(`the label of answer ${key}`, a.label),
        doing: text(`the progress word of answer ${key}`, a.doing),
      })),
    ),
    attention: new Set(read?.attention ?? []),
    streamEnded: text("stream_ended", read?.stream_ended),
    requirementStatuses: new Map(
      rows("requirement_statuses", read?.requirement_statuses?.map((r) => ({ ...r, key: r.status })), (r, key) => ({
        meaning: text(`the meaning of requirement status ${key}`, r.meaning),
        allows: text(`what requirement status ${key} allows`, r.allows),
        acts: r.acts ?? [],
      })),
    ),
    arms: !read?.knowledge_arms?.length
      ? []
      : rows("knowledge_arms", read.knowledge_arms, (a, key) => ({
          key,
          label: text(`the label of arm ${key}`, a.label),
          what: text(`what arm ${key} says`, a.what),
          part: text(`the part of arm ${key}`, a.part),
        })).map(([, a]) => a),
    notOffered: new Set((read?.not_offered ?? []).map((f) => f.key ?? "")),
  };
  if (!words.attention.size) missing.push("attention");
  if (missing.length) throw new Error(`the API's vocabulary is missing ${missing.join(", ")}`);
  return words;
}

/** Why a job needs a person, as the server labels it. A kind it did not label is shown as written. */
export const needLabel = (words: Words, kind: string) => words.needs.get(kind) ?? kind.replaceAll("_", " ");

export const WordsContext = createContext<Words | null>(null);

export function useWords(): Words {
  const words = useContext(WordsContext);
  if (!words) throw new Error("the server's words are read only inside <WordsGate>");
  return words;
}
