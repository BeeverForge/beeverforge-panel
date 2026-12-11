// Which of the tech lead's narration is news, and how loudly to say it.
import type { CoordinatorMessage } from "../api/types";
import type { ToastTone } from "../ui/toast";

/** The newest narration id announced, per project. The core numbers each project's narration on
 *  its own (one coordinator per project, its ids kept rising across continue-as-new), so the same id
 *  is used by every project and only a mark per project says what is new (#263). */
export type Marks = ReadonlyMap<string, number>;

/** What of `list` is new since `marks`, in the order it came, and the marks that follow. The first
 *  list read (`marks` null) is only the baseline. A project first heard of later starts at no mark,
 *  so all it says is news: its tech lead has just begun to speak. */
export function newsOf(list: CoordinatorMessage[], marks: Marks | null): { marks: Marks; fresh: CoordinatorMessage[] } {
  const next = new Map(marks ?? []);
  const fresh: CoordinatorMessage[] = [];
  for (const m of list) {
    if (typeof m.id !== "number") continue;
    const project = m.project ?? "";
    if (marks && m.id > (marks.get(project) ?? 0)) fresh.push(m);
    next.set(project, Math.max(next.get(project) ?? 0, m.id));
  }
  return { marks: next, fresh };
}

/** A failure is announced as one, and stays until it is dismissed. The contract gives a narration
 *  its `kind` and no outcome, so the kind decides where it can: the core says `needs_action` when
 *  a job stopped for a person (a park, a production release that did not complete, staging that
 *  did not verify, an approval window that elapsed) and `review_finding` for a merge the review
 *  flagged. A deploy's narration is `deploy` either way, and ends with the engine's own status word
 *  (`success`, `failure`, `timeout`), which is what is read for it, as the old page read `failure`. */
export function toneOf(m: CoordinatorMessage): ToastTone {
  if (m.kind === "needs_action") return "alarm";
  if (m.kind === "deploy" && /\b(failure|timeout)\b/.test(m.text ?? "")) return "alarm";
  if (m.kind === "review_finding") return "warn";
  return "info";
}
