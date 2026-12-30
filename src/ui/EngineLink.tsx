import { useOffers } from "../api/offers";
import { Icon } from "./Icon";
import { safeHref } from "./safeHref";
import { Said } from "./text";

/** What a link the server gave, and that is not a web address, says instead of opening (#228). */
export const ENGINE_LINK_UNREADABLE = "The engine's link could not be read, so it cannot be opened from here.";

/** What a link says while the answer that would carry its address has not come, and when it could not
 *  be read: neither is a deployment that named no engine UI (#467). */
const ENGINE_LINK_READING = "Reading where the engine's UI is.";
export const ENGINE_LINK_UNREAD = "What says where the engine's UI is could not be read, so it cannot be opened from here.";

/** How the read that carries a link's address stands. */
export type LinkRead = "pending" | "failed" | "read";

/** The same, of a query: one that kept an older answer still has its address to give. */
export const engineReadOf = (query: { data: unknown; isError: boolean } | undefined): LinkRead => (query?.data ? "read" : query?.isError ? "failed" : "pending");

interface Props {
  href?: string | null;
  /** The server's sentence for a link nobody could give (`ui_hint`, `engine_ui_hint`). */
  hint?: string | null;
  /** How the read that carries `href` and `hint` stands. "Nobody said where" is an answer's to give, so
   *  it is said of none that has not come. Left out where the caller draws only an answer it has. */
  read?: LinkRead;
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
 *  Every way into the engine is drawn here, so the rule has one owner (#255), and so has a deployment
 *  that offers none: nothing is drawn (#364). */
export function EngineLink({ href, hint, read = "read", what = "this", label = "Engine", iconOnly = false, iconAfter = false, size = 14, className, offClassName, said = false }: Props) {
  const offered = useOffers();
  if (!offered.offers("engine_link")) return null;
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
  if (!href && read === "pending") {
    // The label keeps its place, so nothing moves when the address comes.
    return (
      <span className={[className, offClassName].filter(Boolean).join(" ")} aria-busy="true" title={ENGINE_LINK_READING} role={iconOnly ? "img" : undefined} aria-label={iconOnly ? ENGINE_LINK_READING : undefined}>
        {body}
      </span>
    );
  }
  const why = href ? ENGINE_LINK_UNREADABLE : read === "failed" ? ENGINE_LINK_UNREAD : (hint && offered.said(hint)) || "Nobody said where this deployment's engine UI is.";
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
