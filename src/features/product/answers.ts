// The person's answers to what the role proposed (#317). A proposal stands in two places, the reply that
// asked and For you, with the same buttons: an answer given in one is drawn in both, from the click on.
// By the proposal's token, which names exactly what was shown, and in memory alone: what was recorded is
// the server's to keep, in its list and in the conversation.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { act } from "../../api/actions";
import { isGatewayFailure, noAnswer, Refusal } from "../../api/http";
import { whyNoAnswer } from "../../app/notDone";
import type { LineRef } from "../../live/asked";
import { newSession, type Outcome, type Staged } from "../../live/productSocket";

/** A click on a proposal: which button, on what, in which conversation, and the reply it stood on. */
export interface Click {
  yes: boolean;
  id: string;
  staged: Staged;
  /** The conversation that asked (`conversationKey`). */
  where: string;
  on?: LineRef;
}

export interface Given extends Click {
  /** What it came to; none while it is on its way. */
  came?: { outcome: Outcome; text: string; ts: string };
}

export const useAnswers = create<{ given: Record<string, Given> }>(() => ({ given: {} }));

const put = (one: Given) => useAnswers.setState((st) => ({ given: { ...st.given, [one.staged.token]: one } }));

export const buttonOf = (c: Click) => (c.yes ? c.staged.approve : c.staged.reject);

/** Whether the proposal was answered, and not only the click: what was refused, or what nobody could
 *  confirm, waits for as long as the server says so. */
export const settled = (one?: Given) => one?.came?.outcome === "recorded" || one?.came?.outcome === "declined";

/** Answers a proposal of `project`. The token travels with the click: it names exactly the proposal that
 *  was shown. THE CLICK HAS AN ID OF ITS OWN (`message_id`, the core's #402): the answer is recorded as
 *  the reply to it, so the sentence drawn when the click returns is drawn once, and replaced by the
 *  recorded row when the conversation is read again. */
export function useAnswer(project: string) {
  const client = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: (c: Click) => act("product_answer", { project, token: c.staged.token, answer: c.yes ? "approve" : "reject", yes: true, message_id: c.id }),
    onMutate: (c) => put(c),
    onSuccess: (out, c) => {
      put({ ...c, came: { outcome: c.yes ? "recorded" : "declined", text: out.message || "Done.", ts: new Date().toISOString() } });
      void client.invalidateQueries({ queryKey: ["product-act"] });
    },
    // A REFUSAL IS THE SERVER'S ANSWER; A GATEWAY OR A DROPPED CONNECTION IS NOT ONE. Only the
    // first is said as "Refused". For the others the answer may well have been recorded, so the
    // sentence says it is not known, and answers the click like any other: if the conversation, read
    // again, holds the recorded reply, that row replaces it.
    onError: (e, c) => {
      const refused = e instanceof Refusal && !isGatewayFailure(e);
      const said = (noAnswer(e) ? whyNoAnswer(e) : (e as Error).message) || "it did not say why";
      const text = refused ? said : `Whether your answer was recorded is not known: ${said}. The conversation will show it once it is read again.`;
      put({ ...c, came: { outcome: refused ? "refused" : "unknown", text, ts: new Date().toISOString() } });
      // Whether it still waits is the server's to say, in the list as in the conversation.
      void client.invalidateQueries({ queryKey: ["product-act", "product_agenda", project] });
    },
  });
  return (click: Omit<Click, "id">) => mutate({ ...click, id: newSession() });
}
