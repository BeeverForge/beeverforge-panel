// What the server says with a verdict besides its sentence: the command that fixes it, what the
// poller last did, and the causes the headline demoted. All of it is the server's (`floor.ladder`);
// the page decides only where each part goes, and that a command is written once. The floor's bar
// and a line's page draw it with these, so the two cannot come to say it differently (#81).
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { useOffers, type Offers } from "../../api/offers";
import type { FloorCause, FloorRead } from "../../api/types";
import { Dot } from "../../ui/Button";
import { Said } from "../../ui/text";
import s from "./verdict.module.css";

type Text = string | null | undefined;

/** The command to write beside what the server said, or "" when what it said already carries it:
 *  a box's clause names `beeverforge box prove <line>` in backticks and sends the same as `cmd`,
 *  and the command is written once, not twice (the core's page does the same, its #692). */
export function commandBeside(cmd: Text, ...said: Text[]): string {
  return cmd && !said.some((text) => text?.includes(cmd)) ? cmd : "";
}

/** What stands under a verdict's sentence: the command (`commandBeside`) and the detail, "" for none. WHERE COMMANDS
 *  ARE NOT OFFERED (#364) `cmd` is the deployment's sentence, once for the verdict: not where the clause named a
 *  command, for it ends with the sentence then, and the detail never does. */
export function besideOf({ shell, said }: Offers, { cmd, clause, detail }: { cmd?: Text; clause?: Text; detail?: Text }): { cmd: string; detail: string } {
  if (shell === null) return { cmd: commandBeside(cmd, clause, detail), detail: detail ?? "" };
  const names = (text: Text) => Boolean(text) && said(text!, true) !== text;
  return { cmd: (cmd || names(detail)) && !names(clause) ? shell : "", detail: said(detail ?? "", true) };
}

/** The command that fixes what the verdict names, or the sentence `besideOf` gives for it. */
export function Command({ cmd, className }: { cmd: string; className?: string }) {
  if (useOffers().shell !== null) return <p className={className}>{cmd}</p>;
  return (
    <p className={`${s.cmd} ${className ?? ""}`}>
      <span className={s.run}>Run</span>
      <code>{cmd}</code>
    </p>
  );
}

/** What the poller last did, as evidence for the verdict ("the poller last fired 3s ago"). It
 *  changes with every read, so it is kept out of the regions read aloud when they change. */
export function Meta({ meta, className }: { meta: Text; className?: string }) {
  if (!meta) return null;
  return <p className={`${s.meta} ${className ?? ""}`}>{meta}</p>;
}

/** The dot of a cause: a card that is moving is gold, as it is on the cabinet and in the census, and
 *  every other cause takes the colour of its level. Keyed on the server's `cause`, not its words. */
const toneOf = ({ level, cause }: Pick<FloorCause, "level" | "cause">) =>
  cause === "running" ? "run" : level === "err" || level === "warn" ? "alarm" : level === "clock" ? "clock" : "idle";

/** The causes the headline demoted, each with its own command, and how many more there are: a
 *  summary that names one held line must not hide that two others are held too. */
export function AlsoCauses({ also, more, className }: { also: FloorCause[] | null | undefined; more: number | null | undefined; className?: string }) {
  const rest = more ?? 0;
  const offered = useOffers();
  if (!also?.length && rest <= 0) return null;
  return (
    <ul className={`${s.also} ${className ?? ""}`} aria-label="Also true">
      {(also ?? []).map((c) => {
        const { cmd } = besideOf(offered, c);
        return (
          <li key={`${c.cause}${c.project}${c.clause}`} data-level={c.level}>
            <Dot tone={toneOf(c)} />
            <span>
              Also — <Said text={c.clause} />
              {cmd &&
                (offered.shell === null ? (
                  <>
                    {" "}
                    <code>{cmd}</code>
                  </>
                ) : (
                  `${/[.!?…]$/.test(c.clause) ? "" : "."} ${cmd}`
                ))}
            </span>
          </li>
        );
      })}
      {rest > 0 && <li className={s.more}>and {rest} more</li>}
    </ul>
  );
}

/** A cause the server tied to a line, which the line's own row on the floor already says. */
const onALine = (c: FloorCause) => Boolean(c.project);

/** The demoted causes that are the factory's own, said in full; a line's are on its row, and the
 *  floor's bar names those lines with OnTheirLines instead. The server's count of the ones it left
 *  out is not here: it counts causes of every kind, so it closes the whole block (MoreCauses). */
export function FactoryCauses({ also, className }: { also: FloorCause[] | null | undefined; className?: string }) {
  return <AlsoCauses also={also?.filter((c) => !onALine(c))} more={0} className={className} />;
}

/** How many more causes the server demoted and did not send, of any kind: said after everything the
 *  bar does say, so it cannot be read as more of the factory's own. */
export function MoreCauses({ more, className }: { more: number | null | undefined; className?: string }) {
  if (!more || more <= 0) return null;
  return <p className={`${s.moreCauses} ${className ?? ""}`}>and {more} more</p>;
}

/** The causes that are a line's, drawn as the lines they name: each a link to its line, under the
 *  server's word for it, in the order the server sent them. The sentence is not written again here;
 *  the line's row says it, and each link carries it for whoever cannot see that row. */
export function OnTheirLines({ also, className }: { also: FloorCause[] | null | undefined; className?: string }) {
  const head = useId();
  const { said } = useOffers();
  const groups = new Map<string, { tone: ReturnType<typeof toneOf>; lines: Map<string, string[]> }>();
  for (const c of (also ?? []).filter(onALine)) {
    const group = groups.get(c.word) ?? { tone: toneOf(c), lines: new Map<string, string[]>() };
    groups.set(c.word, group);
    group.lines.set(c.project, [...(group.lines.get(c.project) ?? []), c.clause]);
  }
  if (!groups.size) return null;
  return (
    <div className={`${s.lines} ${className ?? ""}`}>
      <span className={s.linesHead} id={head}>
        Also on their lines
      </span>
      <ul className={s.groups} aria-labelledby={head}>
        {[...groups].map(([word, g]) => (
          <li key={word} className={s.group} data-tone={g.tone}>
            <span className={s.groupWord}>
              <Dot tone={g.tone} />
              {word}
            </span>
            <ul className={s.tags} aria-label={word}>
              {[...g.lines].map(([project, clauses]) => (
                <li key={project}>
                  <Link to="/p/$project" params={{ project }} className={s.tag} title={clauses.map((t) => said(t).replaceAll("`", "")).join("\n")}>
                    {project}
                    <span className="sr-only">
                      {clauses.map((t, i) => (
                        <span key={i}>
                          {" — "}
                          <Said text={t} />
                        </span>
                      ))}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Census = NonNullable<FloorRead["census"]>;

/** The census's states in the order the floor reads them, each with its word. Working and needs you
 *  are said even at none: "nothing needs you" is an answer. */
const STATES = [
  ["working", "working", true],
  ["needs", "need you", true],
  ["clock", "waiting", false],
  ["armed", "armed", false],
  ["stopped", "stopped", false],
  ["unknown", "unknown", false],
] as const;

/** The floor's lines by state, as the server counted them: one tile for each line, so the shape of
 *  the factory reads at a glance, and the count beside each state in words, which is what a screen
 *  reader is given. The tiles never stand alone: two states share the alarm colour and gold sits
 *  close to it, so each group is spaced apart and named under its tiles. */
export function CensusStrip({ census, className }: { census: Census; className?: string }) {
  const shown = STATES.filter(([k, , always]) => always || (census[k] ?? 0) > 0);
  const lines = STATES.reduce((n, [k]) => n + (census[k] ?? 0), 0);
  const size = lines <= 16 ? "l" : lines <= 32 ? "m" : lines <= 64 ? "s" : "xs";
  return (
    <ul className={`${s.census} ${className ?? ""}`} aria-label="Lines by state" data-size={size}>
      {shown.map(([k, word]) => {
        const n = census[k] ?? 0;
        return (
          <li key={k} className={s.state} data-state={k}>
            <span className={s.tiles} aria-hidden="true">
              {n ? Array.from({ length: n }, (_, i) => <i key={i} />) : <i data-none="" />}
            </span>
            <span className={s.count}>
              <b>{n}</b> {word}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
