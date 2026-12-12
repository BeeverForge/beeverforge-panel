import { Icon } from "./Icon";
import { safeHref } from "./safeHref";
import { Said } from "./text";

/** What a link the server gave, and that is not a web address, says instead of opening (#228). */
export const ENGINE_LINK_UNREADABLE = "The engine's link could not be read, so it cannot be opened from here.";

interface Props {
  href?: string | null;
  /** The server's sentence for a link nobody could give (`ui_hint`, `engine_ui_hint`). */
  hint?: string | null;
  /** What the link opens, for its tooltip: "this run", "this line". */
  what?: string;
  label?: string;
  /** The arrow alone, named for a screen reader: for a row that has no room for a word. */
  iconOnly?: boolean;
  iconAfter?: boolean;
  size?: number;
  className?: string;
  offClassName?: string;
  /** Where the link cannot be followed, draw the sentence itself in view, instead of the label with
   *  the sentence behind a tooltip: for a row of words (a list of settings), which whoever cannot
   *  hover reads too. The sentence is drawn as the server wrote it, `backticks` as code. */
  said?: boolean;
}

/** A way into the engine's own UI. Where nobody said where it is, the control stays and says why
 *  it cannot be followed (the server's sentence) — an empty address is not "no link", it resolves
 *  to the page you are on. An address that is not a web one is said the same way, never linked.
 *  Every way into the engine is drawn here, so the rule has one owner (#255). */
export function EngineLink({ href, hint, what = "this", label = "Engine", iconOnly = false, iconAfter = false, size = 14, className, offClassName, said = false }: Props) {
  const icon = <Icon name="external" size={size} />;
  const body = iconOnly ? icon : iconAfter ? <>{label} {icon}</> : <>{icon} {label}</>;
  const to = safeHref(href);
  if (to) {
    return (
      <a className={className} href={to} target="_blank" rel="noreferrer" title={`Open ${what} in the engine's own UI`} aria-label={iconOnly ? `Open ${what} in the engine` : undefined}>
        {body}
      </a>
    );
  }
  const why = href ? ENGINE_LINK_UNREADABLE : hint || "Nobody said where this deployment's engine UI is.";
  if (said) {
    return (
      <span className={[className, offClassName].filter(Boolean).join(" ")}>
        <Said text={why} />
      </span>
    );
  }
  return (
    <span className={[className, offClassName].filter(Boolean).join(" ")} aria-disabled="true" title={why} role={iconOnly ? "img" : undefined} aria-label={iconOnly ? `Engine link unavailable: ${why}` : undefined}>
      {body}
      {!iconOnly && <span className="sr-only"> — unavailable: {why}</span>}
    </span>
  );
}
