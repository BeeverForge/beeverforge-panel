// Which of the tech lead's waiting questions this person may answer (#334), by the row the core takes an
// answer by (`POST /api/messages/{project}/answer` in the core's docs/reference/the-front-end-api.md): the
// row a staged proposal runs, or `ask` for a question that stages nothing.
import { useMay } from "../../api/useMay";
import type { PendingQuestion } from "../../api/types";

/** A question that stages a proposal of the product role, as the answer route itself tells one:
 *  `answer_channel_message` in the core's `api/app.py`, at `contract/core-ref`. */
const staged = (question: PendingQuestion) => question.token?.includes("|") === true;

/** THE CONVERSATION DOES NOT SAY WHICH ACT A PROPOSAL STAGES: the core knows it from a payload it keeps to
 *  itself (`row_for_staged`). So it is asked about by the act that asks the least of a person: whoever the core
 *  refuses this one it refuses each of the others (a requester's or a product owner's, and a product owner is a
 *  requester), and is offered no answer here. Anybody else is offered it, so nobody loses one they may give;
 *  where the act turns out to be a product owner's alone, the core says so after the press, as it did before.
 *  This goes once the core names the row on the question. */
const STAGED = "product_answer";
/** Two answers cover every question of a line, however many wait: none is asked about by itself. */
export function useMayAnswer(project: string): (question: PendingQuestion) => boolean {
  const plain = useMay(project, "ask").state === "allowed";
  const proposal = useMay(project, STAGED).state === "allowed";
  return (question) => (staged(question) ? proposal : plain);
}
