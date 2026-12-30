// A pull request on a forge this platform holds itself: what it says, its review, and its diff.
//
// EACH PART IS ITS OWN READ (`app._pr_detail`): the state, the description, the reviews and the
// diff are asked of the forge one by one, and a part the forge did not answer is `null`, which is
// never the same as one that is empty. So each part says which it is, and one that failed does not
// hide the others.
import { useQuery } from "@tanstack/react-query";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import { useScope } from "../../api/scope";
import { useAllowed } from "../../api/useMay";
import type { PullRequestEvent } from "../../api/types";
import { ago, exactly, useNow } from "../../live/clock";
import { Dialog } from "../../ui/Dialog";
import { Button, Note, Skeleton } from "../../ui/Button";
import { Markdown } from "../../ui/Markdown";
import { useBoardWrites } from "./useBoard";
import { AskAgain } from "./AskAgain";
import { RereadNote } from "./RereadNote";
import { MayUnread } from "../../app/MayUnread";
import { Refused } from "../../app/Refused";
import { WhoUnread } from "../../app/WhoUnread";
import { AskTheProduct } from "../../app/AskTheProduct";
import s from "./board.module.css";

export function PrDrawer({ project, pr, onClose }: { project: string; pr: string; onClose: () => void }) {
  const { said } = useOffers();
  // A pull request is code, and the core keeps it on the floor even where a product credential may
  // read the board (`app._the_product_owners_board` refuses `?pr=`): it is not asked for one (#247).
  const scope = useScope();
  // The board's own read (shared with the page behind) says whether, and how often, to poll; the
  // drawer follows it as a card's does, so its checks and merge state stay current while it is
  // open. Unset or zero: read once. Refetching keeps the data on screen until the answer lands.
  const board = useQuery(q.board(project));
  const secs = board.data?.poll_seconds;
  const read = useQuery({ ...q.board(project, undefined, pr.replace(/^#/, "")), enabled: scope.floor, refetchInterval: secs && secs > 0 ? secs * 1000 : false });
  const writes = useBoardWrites(project);
  const merges = useAllowed(project, "pr_merge");
  const now = useNow();
  const p = read.data?.pr;
  // The core answers `ref` as it was asked, so without a `#`: the name is the address's own number.
  const name = `#${pr.replace(/^#/, "")}`;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} variant="drawer" title={`Pull request ${name}`} width={720} tools={<AskTheProduct project={project} about={`pull request ${name}`} />}>
      <MayUnread />
      <RereadNote read={read} what="pull request" />
      {scope.productOnly ? (
        <Note icon="alert">This credential is for the product area, and a pull request is the floor's: it can be read with a floor credential, or the administrator's.</Note>
      ) : scope.unread ? (
        // The read is not sent, so it would be waited for without end.
        <WhoUnread so="so this pull request, which is the floor's, is not asked for until it is read again." />
      ) : read.isPending ? (
        <Skeleton w="100%" h={200} />
      ) : !p ? (
        <Note tone="alarm" icon="alert">
          This pull request could not be read. {read.error instanceof Error ? read.error.message : ""}
          <AskAgain read={read} />
        </Note>
      ) : (
        <div className={s.drawerBody}>
          <div className={s.cardMeta}>
            {p.state ? (
              <span className={s.stateChip} data-state={p.state}>
                {p.state}
              </span>
            ) : (
              <span className={s.sub}>Its state could not be read.</span>
            )}
            {p.can_merge_here && merges && (
              <Button size="sm" tier="primary" icon="merge" busy={writes.mergePr.isPending} onClick={() => writes.mergePr.mutate({ pr: pr.replace(/^#/, "") })}>
                Merge
              </Button>
            )}
          </div>
          <Refused error={writes.mergePr.error} />

          {/* THE FORGE'S OWN WORDS: git names the file in the way, and that name is what a person
              acts on. Shown whenever the forge left them, on a pull request read fine too. */}
          {p.refused && (
            <section>
              <h3 className={s.h3}>The forge refused the merge</h3>
              <pre className={s.refused}>{said(p.refused)}</pre>
              <p className={s.sub}>{said(p.refused) === p.refused && "These are the forge's own words, not this platform's summary of them."}{merges && " Clear what they name and merge again."}</p>
            </section>
          )}

          <section>
            <h3 className={s.h3}>Description</h3>
            {p.body === null ? (
              <Note tone="alarm">The description could not be read — not the same as one nobody wrote.</Note>
            ) : p.body ? (
              <Markdown>{p.body}</Markdown>
            ) : (
              <p className={s.sub}>Nothing written.</p>
            )}
          </section>

          <section>
            <h3 className={s.h3}>Reviews</h3>
            {p.events === null ? (
              <Note tone="alarm">The reviews on this pull request could not be read — not the same as none recorded.</Note>
            ) : !p.events?.length ? (
              <p className={s.sub}>No review recorded on this pull request.</p>
            ) : (
              <ol className={s.thread}>
                {p.events.map((e, i) => (
                  <Review key={i} e={e} now={now} />
                ))}
              </ol>
            )}
          </section>

          <section>
            <h3 className={s.h3}>The change</h3>
            {p.diff === null ? (
              <Note tone="alarm">The change could not be read — not the same as a pull request that changes nothing.</Note>
            ) : p.diff ? (
              // Focusable so a keyboard can scroll to the end of a long line (WCAG 2.1.1).
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
              <pre className={s.diff} role="region" aria-label="The change" tabIndex={0}>
                {p.diff.split("\n").map((line, i) => (
                  <span key={i} data-line={line.startsWith("+++") || line.startsWith("---") ? "file" : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : line.startsWith("@@") ? "hunk" : undefined}>
                    {line}
                    {"\n"}
                  </span>
                ))}
              </pre>
            ) : (
              <p className={s.sub}>Read fine — this pull request changes nothing.</p>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}

/** One review as the forge recorded it (`forge/local.py::review_pr`): its verdict (`approve`,
 *  `comment`, `request-changes`), what it said, and when. */
function Review({ e, now }: { e: PullRequestEvent; now: number }) {
  return (
    <li>
      <div className={s.commentHead}>
        <b>{e.event ? e.event.replaceAll("-", " ") : "a review with no verdict"}</b>
        {e.at && <time dateTime={e.at}>{[exactly(e.at), ago(e.at, now)].filter(Boolean).join(" · ")}</time>}
      </div>
      {e.body ? <Markdown breaks>{e.body}</Markdown> : <p className={s.sub}>It said nothing more.</p>}
    </li>
  );
}
