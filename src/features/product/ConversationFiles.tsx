// The files of the conversation that is open, above the product's documents: each one is either the
// product's already (filed, and where) or offered to be filed into it, and each can be discarded.
// Filing writes to the context repository. Each of the two is offered to who the server says may (#335).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "../../api/generated/openapi";
import { act } from "../../api/actions";
import { get, seg } from "../../api/http";
import { useRoomAllowed } from "../../api/roomMay";
import { sayNotDone } from "../../app/notDone";
import { Button, Note, Skeleton } from "../../ui/Button";
import { toast } from "../../ui/toast";
import { bytes, conversationQuery, filesKey } from "./attachments";
import { AskInPlace } from "./AskInPlace";
import { useQuestion } from "./useQuestion";
import { discardedKey, useDiscarded } from "./discarded";
import { PANEL_TITLE_KEY } from "./frame";
import s from "./product.module.css";

type Sent = components["schemas"]["SentFile"];

/** Where the product keeps a filed file: the path the server sends, `""` while nobody filed it
 *  (core #1342: a path, not a flag). */
const filedAt = (f: Sent) => f.filed ?? "";
const isFiled = (f: Sent) => filedAt(f) !== "";

export function ConversationFiles({ project, room, session, agent }: { project: string; room: boolean; session: string; agent: string }) {
  const read = useQuery({
    queryKey: filesKey(project, room, session),
    queryFn: () => get<components["schemas"]["AttachmentLimitsRead"]>(`/api/product/${seg(project)}/attachments?${conversationQuery(room, session)}`),
  });
  const mayFile = useRoomAllowed(project, "product_file_attachment");
  // IN THE PROJECT'S ROOM THE CORE ASKS FOR MORE THAN THIS ANSWER SAYS (`per_param: room`): there a file is a
  // product owner's to discard, and the read has no way to name a conversation. Whoever is refused here is
  // refused there too, and is not offered it; anybody else is offered it in the room as before, and the core
  // says so if it is not theirs. This goes once the read can be asked about a conversation.
  const mayDiscard = useRoomAllowed(project, "product_discard_attachment");
  if (read.isPending) return <Skeleton w="100%" h={40} />;
  if (read.isError) return <Note tone="alarm">The files of this conversation could not be read: {(read.error as Error).message}</Note>;
  const files = (read.data?.files ?? []).filter((f) => f.id);
  if (!files.length) return null;
  return (
    <section className={s.here} aria-label="In this conversation">
      <h3 className={s.h3}>In this conversation</h3>
      <ul className={s.hereList}>
        {files.map((f) => (
          <FileRow key={f.id} f={f} project={project} room={room} session={session} agent={agent} may={{ file: mayFile, discard: mayDiscard }} />
        ))}
      </ul>
    </section>
  );
}

/** One file: where it is, and the two things a person can do with it, each asked in place. */
function FileRow({ f, project, room, session, agent, may }: { f: Sent; project: string; room: boolean; session: string; agent: string; may: Record<"file" | "discard", boolean> }) {
  const client = useQueryClient();
  const question = useQuestion<"file" | "discard">((what) => may[what], PANEL_TITLE_KEY);
  const id = f.id!;
  const name = f.name || id;
  const key = (what: string) => `file:${id}:${what}`;
  const params = { project, attachment: id, room: room ? "1" : "0", session: room ? "" : session };
  // Both lists are read again after either: this one, and the product's documents.
  const refresh = () => {
    void client.invalidateQueries({ queryKey: filesKey(project, room, session) });
    void client.invalidateQueries({ queryKey: ["product-docs", project] });
  };
  const file = useMutation({
    mutationFn: () => act("product_file_attachment", params),
    onSuccess: (out) => {
      toast.ok("Filed", out.message || "the file is in the product");
      question.end(may.discard ? key("discard") : PANEL_TITLE_KEY);
    },
    onError: (e) => {
      question.refuse(e);
      sayNotDone(e, "Not filed", `Filing ${name}`, "The files are read again: one that was filed says where.", true);
    },
    onSettled: refresh,
  });
  const discard = useMutation({
    mutationFn: () => act("product_discard_attachment", params),
    onSuccess: (out) => {
      toast.ok("Discarded", out.message || "the file left this conversation");
      useDiscarded.getState().add(discardedKey({ project, room, session }, id));
      // Its row goes with the next read, so the focus goes to the panel it was in.
      question.end(PANEL_TITLE_KEY);
    },
    onError: (e) => {
      question.refuse(e);
      sayNotDone(e, "Not discarded", `Discarding ${name}`, "The files are read again: one that was discarded is no longer listed.", true);
    },
    onSettled: refresh,
  });
  return (
    <li className={s.hereRow}>
      <b>{name}</b>
      <span className={s.sub}>
        {bytes(f.size ?? 0)} · {isFiled(f) ? (filedAt(f) ? <>in the product, at <code>{filedAt(f)}</code></> : "in the product") : "only in this conversation"}
      </span>
      {question.asked === "file" ? (
        <AskInPlace question={`File “${name}” into the product?`} yes="File it" may={question.may} refusal={question.refusal} busy={file.isPending} onYes={() => file.mutate()} onNo={() => question.end(key("file"))}>
          <p>
            It is committed to from-chat/ in the product&apos;s context repository and read at once. From then on {agent} finds it in every conversation, for everyone who talks to it.
          </p>
        </AskInPlace>
      ) : question.asked === "discard" ? (
        <AskInPlace question={`Discard “${name}”?`} yes="Discard it" no="Keep it" ends may={question.may} refusal={question.refusal} busy={discard.isPending} onYes={() => discard.mutate()} onNo={() => question.end(key("discard"))}>
          <p>
            It leaves this conversation: it can no longer be opened here, and its bytes are erased unless another conversation holds it. This cannot be undone. The message that carried it still names it, and what {agent} already said about it stays.
            {isFiled(f) && ` Its copy in the product${filedAt(f) ? ` (${filedAt(f)})` : ""} stays: it is the product's.`}
          </p>
        </AskInPlace>
      ) : (
        <span className={s.hereActs}>
          {isFiled(f) ? (
            <span className={s.reqState} data-status="accepted">filed</span>
          ) : may.file && (
            <Button size="sm" data-focus-key={key("file")} onClick={() => question.ask("file")}>
              File into the product
            </Button>
          )}
          {may.discard && (
            <Button size="sm" tier="quiet" data-focus-key={key("discard")} onClick={() => question.ask("discard")}>
              Discard
            </Button>
          )}
        </span>
      )}
    </li>
  );
}
