// Which column of the line's board is each of the core's stages, and which column work is picked
// up from, read through the catalogued `project_board_columns` row as the old page's
// `paintBoardMap` did (`panel.html` 4101-4117). A stage no column is reads "unmapped", what the
// doctor's `board_columns` finding calls it; a pickup column the board does not have is flagged,
// since the name alone reads as healthy; and a read that was refused or failed is said, never drawn
// as an empty map, which would read as "nothing is mapped".
import { useQuery } from "@tanstack/react-query";
import { Refusal } from "../../api/http";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import type { BoardColumns as BoardRead } from "../../api/types";
import { useMay } from "../../api/useMay";
import { useWords } from "../../api/words";
import { retryRead } from "../../app/queryClient";
import { Note, Skeleton } from "../../ui/Button";
import { Said } from "../../ui/text";
import s from "./line.module.css";

/** The row's own refusal: an outcome (`ok: false`) carrying the server's sentence. A gateway that
 *  answered for an API that did not sends none. */
const isOutcome = (error: unknown) => error instanceof Refusal && (error.body as { ok?: unknown } | null)?.ok === false;

export function BoardColumns({ project }: { project: string }) {
  const { shell } = useOffers();
  const words = useWords();
  // The core gives this row to an operator and does not mark it as one that only reads, so it is asked about as a
  // change is (#340): whoever may not run it is told why, and nothing is sent for them.
  const may = useMay(project, "project_board_columns");
  const read = useQuery({
    ...q.boardColumns(project),
    enabled: may.state === "allowed",
    // A board the row could not read is its own 503 (`UNAVAILABLE`), the server's verdict: said at
    // once. A gateway's 503 is asked again, as every read's is (#62).
    retry: (count, error) => !isOutcome(error) && retryRead(count, error),
  });
  const board = read.data?.data as BoardRead | undefined;
  return (
    <section className={s.panel} aria-labelledby="columns-title">
      <h2 id="columns-title" className={s.panelTitle}>
        Board columns
      </h2>
      {may.state === "refused" ? (
        <Note>{may.why ?? "The server does not let you read this board's columns."}</Note>
      ) : may.state === "failed" ? (
        // The page says once what failed, with the way to ask again (`MayUnread`).
        <Note>The board&apos;s columns are not asked for until what you may do is read again.</Note>
      ) : read.isPending ? (
        <Skeleton w="100%" h={90} />
      ) : read.isError ? (
        <Note tone="alarm">
          {isOutcome(read.error) ? (
            // The row refused: its own sentence, which names what to run.
            <Said text={read.error.message} />
          ) : (
            // Anything else (a gateway past its retries, a refusal no outcome carries, a read that
            // never arrived) is said as a failed read with its reason: "the API answered 502" alone
            // would not say what could not be read.
            <>The board&apos;s columns could not be read — {read.error.message}</>
          )}
        </Note>
      ) : !board?.board ? (
        // A project with no board is a setup of its own, said in the server's words.
        <Note>{read.data.message ? <Said text={read.data.message} /> : `${project} has no board configured.`}</Note>
      ) : (
        <dl className={s.cockpit}>
          {Object.entries(board.mapping ?? {}).map(([stage, column]) => (
            <div key={stage}>
              <dt title={words.stages.get(stage)}>{stage.replaceAll("_", " ")}</dt>
              <dd>{column || <span className={s.sub}>unmapped</span>}</dd>
            </div>
          ))}
          <div>
            <dt>pickup</dt>
            <dd>
              {board.pickup || <span className={s.sub}>none named</span>}
              {/* Only when the row says so: a core that did not send the field has not said the
                  board lacks the column. */}
              {board.pickup_on_board === false && <span className={s.offBoard}>not a column of this board</span>}
            </dd>
          </div>
        </dl>
      )}
      <p className={s.columnsHow}>
        Which column is which stage, and which one work is picked up from
        {shell === null ? (
          <>
            : <code>beeverforge project set-board-columns {project} todo=&lt;column&gt; …</code> (<code>--pickup &lt;column&gt;</code> for the pickup column).
          </>
        ) : (
          <>, is set on the server. {shell}</>
        )}
      </p>
    </section>
  );
}
