// One card, opened in the product room (`product_board` with `card`): what it asks for, where it
// is, what the product role owes the person about it, and what they may do to it from here —
// close or remove it, put it in the queue, accept the change they tried, or send it back for
// another pass.
//
// WHAT IS OFFERED IS THE SERVER'S TO SAY. Each control is drawn only where the card's own view
// offers it to this viewer (`card_view`, `ProductModule.queue_view`, `accept_view`, `adjust_view`),
// in the words it sends, in the project's language. Where it is not offered, its sentence says why,
// and there is no button. What a press came to is the row's own sentence, said on the card.
//
// CLOSING AND REMOVING ARE THE ONE EXCEPTION: of those two the view says what the card allows, and not who
// may, so they are asked about as any other control of the room is (`product_withdraw_card`, #335).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { act } from "../../api/actions";
import { useOffers } from "../../api/offers";
import { useRoomAllowed } from "../../api/roomMay";
import { cameTo } from "../../app/notDone";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Markdown } from "../../ui/Markdown";
import { useFocusKept } from "../../ui/useFocusKept";
import { useQuestion } from "./useQuestion";
import s from "./product.module.css";

type Words = Record<string, string | undefined>;

/** A control the server offers to this viewer, or the sentence of why it does not. */
interface Offer {
  offered?: boolean;
  note?: string;
  words?: Words;
}

/** `product_board`'s `card` (`catalog._product_board`, `catalog.card_view`). */
export interface RoomCard {
  ref?: string;
  readable?: boolean;
  title?: string;
  body?: string;
  state?: string;
  column?: string;
  owed?: string;
  opened_by_product?: string;
  started?: boolean;
  finished?: boolean;
  /** Whether this tracker removes a card, or can only close one (`card_view`). */
  removes?: boolean;
  open?: boolean;
  /** The close and remove controls' words (`voice.card_controls`). */
  words?: Words;
  queue?: Offer;
  /** `head` is what the person tried; it travels with the yes, so a rebuilt preview is refused. */
  accept?: Offer & { head?: string };
  /** `corrects`: the card's criteria may be edited with the pass; `criteria` are its current ones.
   *  `limit`: the most characters the server takes for what is asked of the pass. */
  adjust?: Offer & { corrects?: boolean; criteria?: string[]; limit?: number };
  /** A card whose work stopped and waits on a person (`ProductModule.parked_view`, core #482):
   *  `line` is what the stop means in the viewer's register (never the tech lead's triage, ADR-0052
   *  D10), `offered` whether this viewer may send it back, `corrects` whether its bar may be
   *  narrowed, and `note` who may when they may not. */
  parked?: Offer & { line?: string; corrects?: boolean; criteria?: string[]; limit?: number };
  /** The latest comments people wrote on it, none the platform wrote (`board.said_by_people`).
   *  `null` is a thread that could not be read; absent, the server sent none for this card. */
  comments?: { author?: string; body?: string; created_at?: string }[] | null;
}

interface Said {
  ok: boolean;
  message: string;
  /** Which press it answered. */
  how: string;
}

const failed = (e: unknown) => cameTo(e) || "I could not do that just now.";

/** What the focus goes to where the control that held it is no more, by its `data-focus-key`. */
const THE_CARD = "room-card";
/** What the box for one more pass, or for a stopped card's next attempt, takes where the server
 *  names no number (a server from before it published one): what such a server takes. */
const ADJUST_CHARS_WHEN_NOT_TOLD = 2000;

export function ProductCard({ project, cardRef, onBack }: { project: string; cardRef: string; onBack: () => void }) {
  const client = useQueryClient();
  const key = ["product-act", "product_board", project, { card: cardRef }];
  const read = useQuery({
    queryKey: key,
    queryFn: async () => ((await act("product_board", { project, card: cardRef }, { reads: true })).data?.card as RoomCard | undefined) ?? { ref: cardRef, readable: false },
  });
  const [said, setSaid] = useState<Said | null>(null);
  const offered = useOffers();
  const [busy, setBusy] = useState("");
  const withdraws = useRoomAllowed(project, "product_withdraw_card", { card: cardRef });
  // Asked when it stops being theirs to do: dropped, so that it does not come back by itself, unless the
  // server refused it, which stays with its sentence.
  const question = useQuestion<"close" | "remove">(() => withdraws, THE_CARD);
  const asking = question.asked;
  const [reason, setReason] = useState("");
  const [queueing, setQueueing] = useState(false);
  const [adjusting, setAdjusting] = useState<null | { instruction: string; criteria: string }>(null);
  /** Something to send: an instruction, or a bar that is not the one the card has. */
  const resumeReady = (r: { how: string; instruction: string; criteria: string }, current: string[] | undefined) =>
    Boolean(r.instruction.trim()) || (r.how === "narrow" && Boolean(r.criteria.trim()) && r.criteria.trim() !== (current ?? []).join("\n").trim());
  const [resuming, setResuming] = useState<null | { how: "instruction" | "narrow"; instruction: string; criteria: string }>(null);

  /** One press: the row's sentence is kept on the card, and the card and the list are read again. */
  async function press(what: string, name: string, params: Record<string, unknown>, after: () => void = () => {}) {
    setBusy(what);
    try {
      const out = await act(name, { project, ...params });
      setSaid({ ok: true, message: out.message || "Done.", how: what });
      after();
    } catch (e) {
      setSaid({ ok: false, message: failed(e), how: what });
      if (what === asking) question.refuse(e);
    } finally {
      setBusy("");
      await client.invalidateQueries({ queryKey: ["product-act", "product_board", project] });
    }
  }

  const back = (
    <Button size="sm" tier="quiet" icon="arrowLeft" onClick={onBack}>
      All cards
    </Button>
  );
  const lastWord = useFocusKept<HTMLParagraphElement>(said && !said.ok ? said : null);
  /** A question the server refused stays open, though the card's view offers it no more, until it is closed. */
  const kept = (what: string) => said?.how === what && !said.ok;
  const outcome = said && (
    <p ref={lastWord} tabIndex={-1} className={s.cardSaid} role="status" data-ok={said.ok}>
      {offered.said(said.message)}
    </p>
  );

  if (read.isPending) {
    return (
      <div className={s.roomCard}>
        {back}
        <Skeleton w="100%" h={120} />
      </div>
    );
  }
  const c = read.data;
  if (read.isError || !c || !c.readable) {
    // A CARD REMOVED FROM HERE IS GONE, AND THE ROW'S SENTENCE SAYS SO, not "could not be read".
    // Any other press's sentence stays above the note: a refusal is not why the card is unread.
    const removed = said?.ok && said.how === "remove";
    return (
      <div className={s.roomCard} tabIndex={-1} data-focus-key={THE_CARD}>
        {back}
        {outcome}
        {!removed && <Note tone="alarm">This card could not be read. {read.error instanceof Error ? read.error.message : ""}</Note>}
      </div>
    );
  }

  const w = c.words ?? {};
  const ref = c.ref ?? cardRef;
  const closed = c.state === "closed" || c.open === false;
  return (
    <article className={s.roomCard} aria-labelledby="room-card-title" tabIndex={-1} data-focus-key={THE_CARD}>
      {back}
      <h3 id="room-card-title" className={s.roomCardTitle}>
        <span className={s.reqNo}>#{ref}</span> {c.title}
      </h3>
      <p className={s.sub}>
        {c.column || "in no column"}
        {closed ? " · closed" : ""}
      </p>
      {c.body ? <Markdown>{c.body}</Markdown> : <p className={s.sub}>Nothing written.</p>}
      {c.owed && <p className={s.owed}>{c.owed}</p>}

      {c.parked?.line && (
        <div className={s.cardAct} data-parked>
          <p className={s.sub}>{c.parked.line}</p>
          {!c.parked.offered && !(resuming && kept("resume")) ? (
            c.parked.note && <p className={s.sub}>{offered.said(c.parked.note)}</p>
          ) : resuming ? (
            <form
              className={s.confirm}
              onSubmit={(e) => {
                e.preventDefault();
                const instruction = resuming.instruction.trim();
                // THE BAR TRAVELS ONLY WHEN THE PERSON NARROWS IT, and only where the server offered that.
                const narrowing = resuming.how === "narrow" && c.parked?.corrects;
                if (!resumeReady(resuming, c.parked?.criteria) || !c.parked?.offered) return;
                const params: Record<string, unknown> = { number: ref, instruction };
                if (narrowing) params.criteria = resuming.criteria;
                void press("resume", "product_resume_parked", params, () => setResuming(null));
              }}
            >
              <p>{(resuming.how === "narrow" ? c.parked.words?.ask_narrow : c.parked.words?.ask_instruction) ?? ""}</p>
              <textarea className={s.cardInput} rows={3} maxLength={c.parked?.limit ?? ADJUST_CHARS_WHEN_NOT_TOLD} value={resuming.instruction} onChange={(e) => setResuming({ ...resuming, instruction: e.target.value })} placeholder={c.parked.words?.instruction} aria-label={c.parked.words?.instruction ?? "What the next attempt should do"} />
              {resuming.how === "narrow" && (
                <textarea className={s.cardInput} rows={4} value={resuming.criteria} onChange={(e) => setResuming({ ...resuming, criteria: e.target.value })} placeholder={c.parked.words?.criteria} aria-label={c.parked.words?.criteria ?? "What it must meet, one per line"} />
              )}
              <div className={s.confirmRow}>
                <Button size="sm" tier="primary" type="submit" busy={busy === "resume"} disabled={!resumeReady(resuming, c.parked.criteria) || !c.parked.offered}>
                  {c.parked.words?.send ?? "Send"}
                </Button>
                <Button size="sm" tier="quiet" onClick={() => setResuming(null)}>
                  {c.parked.words?.cancel ?? "Cancel"}
                </Button>
              </div>
            </form>
          ) : (
            <div className={s.confirmRow}>
              <Button size="sm" onClick={() => (setResuming({ how: "instruction", instruction: "", criteria: "" }), setSaid(null))}>
                {c.parked.words?.send_back ?? "Send it back with an instruction"}
              </Button>
              {c.parked.corrects && (
                <Button size="sm" onClick={() => (setResuming({ how: "narrow", instruction: "", criteria: (c.parked?.criteria ?? []).join("\n") }), setSaid(null))}>
                  {c.parked.words?.narrow ?? "Narrow it"}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {c.comments === null ? (
        <div data-comments>
          <Note tone="alarm">Its comments could not be read just now.</Note>
        </div>
      ) : c.comments?.length ? (
        <section data-comments aria-label="Comments">
          <h4 className={s.sub}>Comments</h4>
          <ul className={s.comments}>
            {c.comments.map((m, n) => (
              <li key={n}>
                <b>{m.author || "unattributed"}</b>
                <Markdown breaks>{m.body ?? ""}</Markdown>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!closed && (
        <div className={s.cardActs}>
          <Offered offer={c.queue} kept={queueing && kept("queue")}>
            {queueing ? (
              <div className={s.confirm}>
                <p>{c.queue?.words?.ask ?? "Putting this card in the queue starts the work, and that spends money."}</p>
                <div className={s.confirmRow}>
                  <Button size="sm" tier="primary" busy={busy === "queue"} disabled={!c.queue?.offered} onClick={() => void press("queue", "product_promote", { numbers: [ref], yes: true }, () => setQueueing(false))}>
                    {c.queue?.words?.queue ?? "Queue it"}
                  </Button>
                  <Button size="sm" tier="quiet" onClick={() => setQueueing(false)}>
                    {w.cancel ?? "Cancel"}
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" onClick={() => (setQueueing(true), setSaid(null))}>
                {c.queue?.words?.queue ?? "Queue it"}
              </Button>
            )}
          </Offered>

          <Offered offer={c.accept}>
            {c.accept?.words?.note && <p className={s.sub}>{c.accept.words.note}</p>}
            <Button size="sm" busy={busy === "accept"} onClick={() => void press("accept", "product_accept_change", { number: ref, head: c.accept?.head ?? "" })}>
              {c.accept?.words?.accept ?? "This is it — accept"}
            </Button>
          </Offered>

          <Offered offer={c.adjust} kept={adjusting !== null && kept("adjust")}>
            {adjusting ? (
              <form
                className={s.confirm}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!adjusting.instruction.trim() || !c.adjust?.offered) return;
                  // THE BAR TRAVELS ONLY WHERE IT MAY MOVE: criteria are sent only where the server
                  // says the product role may correct them, never as a correction it would refuse.
                  const params: Record<string, unknown> = { number: ref, instruction: adjusting.instruction.trim() };
                  if (c.adjust?.corrects) params.criteria = adjusting.criteria;
                  void press("adjust", "product_adjust", params, () => setAdjusting(null));
                }}
              >
                {c.adjust?.words?.ask && <p>{c.adjust.words.ask}</p>}
                <textarea className={s.cardInput} rows={3} maxLength={c.adjust?.limit ?? ADJUST_CHARS_WHEN_NOT_TOLD} value={adjusting.instruction} onChange={(e) => setAdjusting({ ...adjusting, instruction: e.target.value })} placeholder={c.adjust?.words?.instruction} aria-label={c.adjust?.words?.instruction ?? "What is still wrong"} />
                {c.adjust?.corrects && (
                  <textarea className={s.cardInput} rows={4} value={adjusting.criteria} onChange={(e) => setAdjusting({ ...adjusting, criteria: e.target.value })} placeholder={c.adjust?.words?.criteria} aria-label={c.adjust?.words?.criteria ?? "What it must meet, one per line"} />
                )}
                <div className={s.confirmRow}>
                  <Button size="sm" tier="primary" type="submit" busy={busy === "adjust"} disabled={!adjusting.instruction.trim() || !c.adjust?.offered}>
                    {c.adjust?.words?.send ?? "Send"}
                  </Button>
                  <Button size="sm" tier="quiet" onClick={() => setAdjusting(null)}>
                    {c.adjust?.words?.cancel ?? "Cancel"}
                  </Button>
                </div>
              </form>
            ) : (
              <>
                {c.adjust?.words?.note && <p className={s.sub}>{c.adjust.words.note}</p>}
                <Button size="sm" onClick={() => (setAdjusting({ instruction: "", criteria: (c.adjust?.criteria ?? []).join("\n") }), setSaid(null))}>
                  {c.adjust?.words?.adjust ?? "Send back for another pass"}
                </Button>
              </>
            )}
          </Offered>

          {asking ? (
            <form
              className={s.confirm}
              onSubmit={(e) => {
                e.preventDefault();
                if (!reason.trim() || !question.may) return;
                void press(asking, "product_withdraw_card", { number: ref, reason: reason.trim(), remove: asking === "remove" }, () => (question.end(THE_CARD), setReason("")));
              }}
            >
              <p>{asking === "remove" ? w.ask_remove : w.ask_close}</p>
              <input className={s.cardInput} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={w.reason} aria-label={w.reason ?? "Why? (one line)"} />
              <div className={s.confirmRow}>
                <Button size="sm" tier="primary" type="submit" busy={busy === asking} disabled={!reason.trim() || !question.may}>
                  {w.confirm ?? "Confirm"}
                </Button>
                <Button size="sm" tier="quiet" onClick={() => question.end(`card:${asking}`)}>
                  {w.cancel ?? "Cancel"}
                </Button>
              </div>
            </form>
          ) : withdraws && (
            <div className={s.confirmRow}>
              <Button size="sm" tier="quiet" data-focus-key="card:close" onClick={() => (question.ask("close"), setSaid(null))}>
                {w.close ?? "Close card"}
              </Button>
              {/* Where the server says this tracker removes a card (`card_view.removes`), as the
                  board's drawer reads it, and on a card nobody started, as the core's product
                  page draws it (`_bcontrols`): a started card is closed, never removed. */}
              {c.removes && !c.started && (
                <Button size="sm" tier="quiet" data-focus-key="card:remove" onClick={() => (question.ask("remove"), setSaid(null))}>
                  {w.remove ?? "Remove from the board"}
                </Button>
              )}
            </div>
          )}
          {withdraws && w.note && <p className={s.sub}>{w.note}</p>}
        </div>
      )}
      {outcome}
    </article>
  );
}

/** A control drawn where the server offers it; where it does not, its sentence, and no button. */
function Offered({ offer, kept = false, children }: { offer?: Offer; kept?: boolean; children: React.ReactNode }) {
  const { said } = useOffers();
  if (!offer) return null;
  if (!offer.offered && !kept) return offer.note ? <p className={s.sub}>{said(offer.note)}</p> : null;
  return <div className={s.cardAct}>{children}</div>;
}
