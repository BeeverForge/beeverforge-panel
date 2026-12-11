// What the server says with a verdict besides its sentence: the command that fixes it, what the
// poller last did, and the causes the headline demoted. All of it is the server's (`floor.ladder`);
// the page decides only where each part goes, and that a command is written once. The floor's bar
// and a line's page draw it with these, so the two cannot come to say it differently (#81).
import type { FloorCause } from "../../api/types";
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

/** The command that fixes what the verdict names. */
export function Command({ cmd, className }: { cmd: string; className?: string }) {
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

const toneOf = (level: string) => (level === "err" || level === "warn" ? "alarm" : level === "clock" ? "clock" : "idle");

/** The causes the headline demoted, each with its own command, and how many more there are: a
 *  summary that names one held line must not hide that two others are held too. */
export function AlsoCauses({ also, more, className }: { also: FloorCause[] | null | undefined; more: number | null | undefined; className?: string }) {
  const rest = more ?? 0;
  if (!also?.length && rest <= 0) return null;
  return (
    <ul className={`${s.also} ${className ?? ""}`} aria-label="Also true">
      {(also ?? []).map((c) => {
        const cmd = commandBeside(c.cmd, c.clause);
        return (
          <li key={`${c.cause}${c.project}${c.clause}`} data-level={c.level}>
            <Dot tone={toneOf(c.level)} />
            <span>
              Also — <Said text={c.clause} />
              {cmd && (
                <>
                  {" "}
                  <code>{cmd}</code>
                </>
              )}
            </span>
          </li>
        );
      })}
      {rest > 0 && <li className={s.more}>and {rest} more</li>}
    </ul>
  );
}
