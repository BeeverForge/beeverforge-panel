// What the product role's two reading buttons ("Triage the board", "What is waiting on me") came to.
// The Cards view asks; the conversation is where it is said, as a line of the thread that stays
// (the core's page said it there), where a toast left after a few seconds. A line is delivered
// once, to the conversation of the project that is open when it arrives.
import { create } from "zustand";

export interface Report {
  /** Which report this is, so the same one is never drawn twice. */
  n: number;
  project: string;
  label: string;
  text: string;
}

interface ReportState {
  last: Report | null;
  say: (project: string, label: string, text: string) => void;
}

let seq = 0;

export const useReports = create<ReportState>((set) => ({
  last: null,
  say: (project, label, text) => set({ last: { n: ++seq, project, label, text } }),
}));
