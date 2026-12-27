// What a person is told of an action that ended in an error. A refusal is the server's answer, said under
// a title that says it was not done. NO ANSWER IS NOT A REFUSAL (#344): the server may have done it, so the
// title says it is not confirmed, and the sentence says so and where to look before doing it again.
// Nothing here, nor in the query client, sends an action a second time: only a person does.
import { mayNot, noAnswer, Refusal, Unreachable } from "../api/http";
import { toast } from "../ui/toast";

/** What happened to a request nobody answered, without what it means. */
export const whyNoAnswer = (e: Error) => (e instanceof Unreachable ? e.why : e.message);

/** What an action that ended in an error came to, in one sentence: the server's own, or, for a refusal it
 *  gave none with, that and the status. */
export const cameTo = (e: unknown) => {
  if (noAnswer(e)) return `It is not known whether this was done: ${whyNoAnswer(e)}`;
  if (e instanceof Refusal && !e.spoke && e.status < 500) return `The server refused this (${e.status})`;
  return e instanceof Error ? e.message : "";
};

/** `refused` titles the server's refusal. `what` names the action, and `look` is where its outcome shows:
 *  whoever calls this reads that again too. `kept`: the page keeps the sentence where the act was asked
 *  (`Refused`), so the toast may go; without it the toast stays until it is dismissed. A burst refused for
 *  who the person is says its one sentence once (#338). */
export function sayNotDone(e: unknown, refused: string, what: string, look: string, kept = false) {
  if (noAnswer(e)) toast.alarm(`${what}: not confirmed`, `${cameTo(e)}. ${look}`);
  else toast[kept ? "refused" : "alarm"](refused, cameTo(e) || "it did not say why", mayNot(e));
}
