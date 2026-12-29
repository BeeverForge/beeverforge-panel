// Which of the tech lead's waiting questions this person may answer (#334): each by the row of the catalogue its
// answer runs, which the question names (`pending`, in the core's docs/reference/the-front-end-api.md).
import type { PendingQuestion } from "../../api/types";
import { useMayOfEach } from "../../api/useMay";

/** A CORE UP TO 0.4.2 DOES NOT NAME IT. There a question that stages a proposal, which the answer's route tells by
 *  its token, is asked about by `product_answer`, the act that asks the least of a person of those it may stage:
 *  whoever is refused this one is refused each of the others, and nobody loses one they may give. One that stages
 *  nothing is answered as the tech lead is asked. This goes once no such core is served. */
const rowOf = (question: PendingQuestion) => question.action || (question.token?.includes("|") ? "product_answer" : "ask");

/** On how many cards the button on a line's other pages asks, for its number alone: each is a call to the tracker.
 *  A question on one past them is not counted there. The conversation asks for every question it draws. */
export const COUNTED_CARDS = 20;

export function useMayAnswer(project: string, questions: PendingQuestion[], atMost?: number): (question: PendingQuestion) => boolean {
  const may = useMayOfEach(project, rowOf, (question) => question.issue ?? "", questions, atMost);
  return (question) => may(question).state === "allowed";
}
