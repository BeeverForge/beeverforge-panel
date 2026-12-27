// Every write a person makes to a board, each answered by the server's own sentence. A move is
// drawn at once and put back if the server refuses it.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { act } from "../../api/actions";
import { askedAgain, isGatewayFailure, Refusal, Unreachable } from "../../api/http";
import type { ActResult, BoardRead } from "../../api/types";
import { sayNotDone } from "../../app/notDone";
import { toast } from "../../ui/toast";
import type { Fields } from "./cardBody";

export function useBoardWrites(project: string) {
  const client = useQueryClient();
  const refresh = () =>
    void client.invalidateQueries({ queryKey: ["board", project] });

  // Every read of the whole board, whichever page of delivered cards it holds: the board on screen
  // may be a later Done page (`done:<offset>`, #383), and a move is drawn on whichever it is.
  const boards = {
    queryKey: ["board", project],
    predicate: (query: { queryKey: readonly unknown[] }) => {
      const [, , card, pr] = query.queryKey;
      return card === "" && pr === "";
    },
  };

  const move = useMutation({
    mutationFn: (v: { issue: string; column: string }) =>
      act("card_move", { project, issue: v.issue, column: v.column }),
    onMutate: async ({ issue, column }) => {
      await client.cancelQueries(boards);
      const before = client.getQueriesData<BoardRead>(boards);
      client.setQueriesData<BoardRead>(boards, (b) =>
        b
          ? {
              ...b,
              cards: b.cards?.map((c) =>
                c.ref === issue ? { ...c, column } : c,
              ),
            }
          : b,
      );
      return { before };
    },
    onError: (e, { issue }, ctx) => {
      for (const [key, read] of ctx?.before ?? []) if (read) client.setQueryData(key, read);
      // Drawn back where it was, and the board is read again below: with no answer, it may have moved.
      sayNotDone(e, `#${issue} stays where it was`, `Moving #${issue}`, "The board is read again, and shows where the card is.");
    },
    onSuccess: (out, { issue, column }) => {
      const queue = client
        .getQueriesData<BoardRead>(boards)
        .map(([, read]) => read?.pickup_column)
        .find(Boolean);
      if (column === queue)
        toast.ok(
          `#${issue} is in the queue`,
          "Pickup takes it in order — the line runs one card at a time.",
        );
      else toast.ok(`#${issue}`, out.message);
    },
    onSettled: refresh,
  });

  const create = useMutationFor(
    "card_create",
    "Card created",
    "Creating the card",
    project,
    refresh,
    true,
    (out) => {
      const refusal = out.data?.refusal;
      // The card exists, but pickup will not take it: that is said as a warning, not as success.
      if (typeof refusal === "string" && refusal)
        toast.warn("Card created — pickup would refuse it", refusal);
      else toast.ok("Card created", out.message);
    },
  );
  const edit = useMutationFor("card_edit", "Card saved", "Saving the card", project, refresh, true);
  const close = useMutationFor("card_close", "Card closed", "Closing the card", project, refresh);
  const remove = useMutationFor("card_remove", "Card removed", "Removing the card", project, refresh);
  const reopen = useMutationFor("card_reopen", "Card reopened", "Reopening the card", project, refresh);
  const comment = useMutationFor("card_comment", "Comment posted", "Posting the comment", project, refresh);
  const mergePr = useMutationFor("pr_merge", "Merged", "Merging", project, refresh);

  return { move, create, edit, close, remove, reopen, comment, mergePr };
}

/** A write whose answer never came back (no connection, a timeout, a gateway answering for the API):
 *  the server may have done it, so it is neither done nor refused. */
export const isUnconfirmed = (e: unknown) =>
  !isPartial(e) &&
  (e instanceof Unreachable ||
    isGatewayFailure(e) ||
    (e instanceof Error && e.name === "AbortError"));

/** A write the server applied in part. The core has no code "partial": `_card_edit`
 *  (beeverforge/actions/catalog.py) reports an edit that landed in part as a refusal with code
 *  "unavailable" whose `data.changed` lists, comma-separated, what did land. "unavailable" with no
 *  `changed` is a write that did nothing, so it is not done. */
export const isPartial = (e: unknown) => {
  if (!(e instanceof Refusal)) return false;
  const body = e.body as { code?: unknown; data?: { changed?: unknown } | null } | null;
  return body?.code === "unavailable" && typeof body.data?.changed === "string" && body.data.changed.trim() !== "";
};

/** One a drawer or its form asks for, which keeps a refusal where it was asked (`Refused`).
 *  `done` titles the success; `doing` titles a failure, so no title is made by cutting `done` short.
 *  `announce`, when given, says the success instead of the plain `done` toast. */
function useMutationFor(
  name: string,
  done: string,
  doing: string,
  project: string,
  refresh: () => void,
  saves = false,
  announce?: (out: ActResult) => void,
) {
  return useMutation({
    mutationFn: (params: Record<string, unknown>) =>
      act(name, { project, ...params }),
    onSuccess: (out) =>
      announce ? announce(out) : toast.ok(done, out.message),
    onError: (e) =>
      // A partial edit is told once, in the form's own alert, not here.
      saves && isPartial(e)
        ? undefined
        : saves && isUnconfirmed(e)
          ? toast.alarm(
              `${doing} — unconfirmed`,
              "The answer was lost, so the card may have been saved. Check the board before saving again.",
            )
          : sayNotDone(e, `${doing} — not done`, doing, "The board is read again: see what it shows before you do it again.", true),
    // READ AGAIN WHATEVER IT CAME TO: a refused write can leave words on what it was about (a
    // refused merge leaves the forge's own on the pull request), and the page shows them only once
    // it reads them.
    onSettled: refresh,
  });
}

/** The reference of a card the server just made, when it said one. */
export function createdRef(out: ActResult): string {
  const ref = out.data?.issue ?? out.data?.ref;
  return typeof ref === "string" || typeof ref === "number"
    ? String(ref).replace(/^#/, "")
    : "";
}

/** What pickup would make of a draft (`card_check`), and the draft as the server's parser reads it.
 *  `refusal` is "" when pickup would take the card, else the gate's sentence; `fields` is what a
 *  form can hold of the body, or null when the server did not say. */
export async function readCard(project: string, title: string, body: string) {
  const out = await askedAgain(() => act("card_check", { project, title, body }));
  const refusal = out.data?.refusal;
  const fields = out.data?.fields;
  return {
    refusal: typeof refusal === "string" ? refusal : "",
    fields: fields && typeof fields === "object" ? (fields as Fields) : null,
  };
}

/** What pickup would make of a draft: "" when it would take it, else the gate's sentence. */
export async function checkCard(project: string, title: string, body: string) {
  return (await readCard(project, title, body)).refusal;
}
