// The files of the conversation that is open, above the product's documents: each one is either the
// product's already (filed, and where) or offered to be filed into it, and each can be discarded.
// Filing writes to the context repository, so the server holds who may and says so to anybody else.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "../../api/generated/openapi";
import { act } from "../../api/actions";
import { get, seg } from "../../api/http";
import { Button, Note, Skeleton } from "../../ui/Button";
import { toast } from "../../ui/toast";
import { bytes, conversationQuery, filesKey } from "./attachments";
import { discardedKey, useDiscarded } from "./discarded";
import s from "./product.module.css";

type Sent = components["schemas"]["SentFile"];

/** Where the product keeps a filed file: the path the server sends, `""` while nobody filed it
 *  (core #1342: a path, not a flag). */
const filedAt = (f: Sent) => f.filed ?? "";
const isFiled = (f: Sent) => filedAt(f) !== "";

export function ConversationFiles({ project, room, session, agent }: { project: string; room: boolean; session: string; agent: string }) {
  const client = useQueryClient();
  const read = useQuery({
    queryKey: filesKey(project, room, session),
    queryFn: () => get<components["schemas"]["AttachmentLimitsRead"]>(`/api/product/${seg(project)}/attachments?${conversationQuery(room, session)}`),
  });
  const params = (id: string) => ({ project, attachment: id, room: room ? "1" : "0", session: room ? "" : session });
  // Both lists are read again after either: this one, and the product's documents.
  const refresh = () => {
    void client.invalidateQueries({ queryKey: filesKey(project, room, session) });
    void client.invalidateQueries({ queryKey: ["product-docs", project] });
  };
  const file = useMutation({
    mutationFn: (id: string) => act("product_file_attachment", params(id)),
    onSuccess: (out) => toast.ok("Filed", out.message || "the file is in the product"),
    onError: (e) => toast.alarm("Not filed", (e as Error).message || "the file could not be filed just now"),
    onSettled: refresh,
  });
  const discard = useMutation({
    mutationFn: (id: string) => act("product_discard_attachment", params(id)).then((out) => ({ out, id })),
    onSuccess: ({ out, id }) => {
      toast.ok("Discarded", out.message || "the file left this conversation");
      useDiscarded.getState().add(discardedKey({ project, room, session }, id));
    },
    onError: (e) => toast.alarm("Not discarded", (e as Error).message || "the file could not be discarded just now"),
    onSettled: refresh,
  });

  if (read.isPending) return <Skeleton w="100%" h={40} />;
  if (read.isError) return <Note tone="alarm">The files of this conversation could not be read: {(read.error as Error).message}</Note>;
  const files = (read.data?.files ?? []).filter((f) => f.id);
  if (!files.length) return null;
  return (
    <section className={s.here} aria-label="In this conversation">
      <h3 className={s.h3}>In this conversation</h3>
      <ul className={s.hereList}>
        {files.map((f) => {
          const id = f.id!;
          const name = f.name || id;
          const busy = (file.isPending && file.variables === id) || (discard.isPending && discard.variables === id);
          return (
            <li key={id} className={s.hereRow}>
              <b>{name}</b>
              <span className={s.sub}>
                {bytes(f.size ?? 0)} · {isFiled(f) ? (filedAt(f) ? <>in the product, at <code>{filedAt(f)}</code></> : "in the product") : "only in this conversation"}
              </span>
              <span className={s.hereActs}>
                {isFiled(f) ? (
                  <span className={s.reqState} data-status="accepted">filed</span>
                ) : (
                  <Button
                    size="sm"
                    busy={busy && file.isPending}
                    onClick={() =>
                      window.confirm(`File “${name}” into the product? It is committed to from-chat/ in the product's context repository and read at once. From then on ${agent} finds it in every conversation, for everyone who talks to it.`) && file.mutate(id)
                    }
                  >
                    File into the product
                  </Button>
                )}
                <Button
                  size="sm"
                  tier="quiet"
                  busy={busy && discard.isPending}
                  onClick={() =>
                    window.confirm(
                      `Discard “${name}”? It leaves this conversation: it can no longer be opened here, and its bytes are erased unless another conversation holds it. This cannot be undone. The message that carried it still names it, and what ${agent} already said about it stays.${filedAt(f) ? ` Its copy in the product (${filedAt(f)}) stays — it is the product's.` : isFiled(f) ? " Its copy in the product stays — it is the product's." : ""}`,
                    ) && discard.mutate(id)
                  }
                >
                  Discard
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
