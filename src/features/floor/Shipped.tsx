// What the floor finished, newest first. A run the engine has forgotten is still listed from its
// journal, said as such — never dropped, never dressed up as more than the journal knows.
import { Link } from "@tanstack/react-router";
import { ago, money, useNow } from "../../live/clock";
import { Dot, Note, Skeleton } from "../../ui/Button";
import { EngineLink } from "../../ui/EngineLink";
import { useEngine } from "../../live/useLiveQueries";
import { useWords } from "../../api/words";
import { toneOf } from "../../live/pipeline";
import { useShipped } from "./model";
import s from "./shipped.module.css";

export function Shipped({ project, limit = 6 }: { project?: string; limit?: number }) {
  const words = useWords();
  const { runs, total, costs, loading, journalUnread } = useShipped(limit, project);
  const hint = useEngine().data?.ui_hint;
  const now = useNow();
  return (
    <section className={s.box} aria-labelledby="shipped-title">
      <div className={s.head}>
        <h2 id="shipped-title">Recently finished</h2>
        {/* Always there: with no page links in the top bar, this is the floor's way to every run. */}
        <Link to="/logs" className={s.more}>
          {total > limit ? `All ${total} runs` : "All runs"}
        </Link>
      </div>
      {loading ? (
        <div className={s.rows} aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className={s.row}>
              <Skeleton w={28} h={12} />
              <Skeleton w="70%" h={12} />
              <Skeleton w={90} h={12} />
              <Skeleton w={70} h={12} />
              <Skeleton w={40} h={12} />
            </div>
          ))}
        </div>
      ) : !runs.length ? (
        <Note>{journalUnread ? "The engine has no finished runs and the journals could not be read — this is not evidence that nothing ran." : "Nothing finished yet. The first card that merges shows up here."}</Note>
      ) : (
        <ol className={s.rows}>
          {runs.map((r) => {
            const outcome = words.states.get(r.state ?? "")?.ended ?? (r.state ?? "ended").replaceAll("_", " ");
            const deployed = "deploy" in r ? r.deploy : undefined;
            const deploy = words.deploys.get(deployed ?? "");
            const cost = costs.get(`${r.project}#${r.issue}`) ?? ("cost_usd" in r ? r.cost_usd : null);
            return (
              <li key={`${r.project}#${r.issue}#${r.close_time}`} className={s.row}>
                <span className={s.n}>#{r.issue}</span>
                <span className={s.title}>
                  <Link to="/p/$project/logs/$issue" params={{ project: r.project ?? "", issue: r.issue ?? "" }}>
                    {"title" in r && r.title ? r.title : `card #${r.issue}`}
                  </Link>
                  {!project && <span className={s.pj}>{r.project}</span>}
                  {r.forgotten && <span className={s.pj}>from the journal</span>}
                </span>
                <span className={s.when}>
                  {outcome} {ago(r.close_time, now)}
                </span>
                <span className={s.state}>
                  <Dot tone={deployed === "deploy_failed" ? "alarm" : deployed === "deploying" ? "run" : toneOf(words, r.state, "idle")} />
                  {deploy ?? outcome}
                </span>
                <span className={s.cost}>{money(cost)}</span>
                <EngineLink
                  href={"temporal_url" in r ? r.temporal_url : undefined}
                  hint={r.forgotten ? "The engine no longer lists this run — its log is on disk." : hint}
                  what={`run #${r.issue}`}
                  iconOnly
                  size={14}
                  className={s.engine}
                  offClassName={s.engineOff}
                />
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
