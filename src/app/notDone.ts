// What a person is told of an action that ended in an error. A refusal is the server's answer, said under
// a title that says it was not done. NO ANSWER IS NOT A REFUSAL (#344): the server may have done it, so the
// title says it is not confirmed, and the sentence says so and where to look before doing it again.
// Nothing here, nor in the query client, sends an action a second time: only a person does.
import { noAnswer, Unreachable } from "../api/http";
import { toast } from "../ui/toast";

/** What happened to a request nobody answered, without what it means. */
export const whyNoAnswer = (e: Error) => (e instanceof Unreachable ? e.why : e.message);

/** What an action that ended in an error came to, in one sentence; "" when the server gave none. */
export const cameTo = (e: unknown) => (noAnswer(e) ? `It is not known whether this was done: ${whyNoAnswer(e)}` : e instanceof Error ? e.message : "");

/** `refused` titles the server's refusal. `what` names the action, and `look` is where its outcome shows:
 *  whoever calls this reads that again too. */
export function sayNotDone(e: unknown, refused: string, what: string, look: string) {
  if (noAnswer(e)) toast.alarm(`${what}: not confirmed`, `${cameTo(e)}. ${look}`);
  else toast.alarm(refused, cameTo(e) || "it did not say why");
}
