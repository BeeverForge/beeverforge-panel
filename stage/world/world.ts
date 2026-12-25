// The synthetic world of world.json, for what reads it in TypeScript: the browser specs, and the
// rig's seed and the simulator while they are here. The stage's own seed reads the same file
// (stage/world/seed.py). Invented: no customer, no real code.
import { readFileSync } from "node:fs";

export interface WorldCard {
  title: string;
  /** Where the card stands once the world is seeded. A card in Done was delivered: on the stage a
   *  job ran and its pull request was merged; on the rig, which runs no job, the simulator plays it. */
  column: "Backlog" | "TO-DO" | "Done";
  /** The card's text, line by line. */
  body: string[];
  comment?: string;
}

export interface WorldProject {
  name: string;
  cards: WorldCard[];
}

export const WORLD = (JSON.parse(readFileSync(new URL("./world.json", import.meta.url), "utf8")) as { projects: WorldProject[] }).projects;

/** A card whose title is long and holds a word no line break can find: a page must show it whole. */
export const LONG_TITLE = "Search every guide for WeeklyReconciliationSummaryExports";
