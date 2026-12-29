// Where a top bar has no room for them: the theme, signing out, the way back to the page that opened the
// panel and, inside a line, the way to the floor, each by name.
import { Link } from "@tanstack/react-router";
import type { Deployment } from "../api/deployment";
import { Drop } from "../ui/Drop";
import { Icon } from "../ui/Icon";
import { BackLink } from "./BackLink";
import { SignOut } from "./SignOut";
import s from "./linebar.module.css";

interface Props {
  themeLabel: string;
  onTheme: () => void;
  /** The sign-out address; null when the server named one that cannot be followed (#228). */
  logout: string | null | undefined;
  /** Who is signed in, and a narrowed credential's scopes where the bar shows no role; empty when not known. */
  identity?: string;
  floor: boolean;
  /** What the server says of the deployment (#365): its name, cut short in a narrow bar, is whole here. */
  deployment?: Deployment;
  /** Where the project's pages offer the product role (#96) and the bar has no room for its button. */
  onProduct?: () => void;
  /** When the bar shows it. */
  className?: string;
}

export function MoreMenu({ themeLabel, onTheme, logout, identity, floor, deployment, onProduct, className }: Props) {
  return (
    <Drop
      label="More"
      width={260}
      trigger={
        <button type="button" className={[s.more, className].filter(Boolean).join(" ")} aria-label="More">
          <Icon name="more" size={15} />
        </button>
      }
    >
      {(close) => (
        <div className={s.menu}>
          {deployment?.name && <div className={s.menuWho}>On {deployment.name}</div>}
          {identity && <div className={s.menuWho}>Signed in as {identity}</div>}
          {deployment?.back && <BackLink back={deployment.back} className={s.menuItem} />}
          {floor && (
            <Link to="/" className={s.menuItem} onClick={close}>
              <Icon name="line" size={15} />
              <span>The floor</span>
            </Link>
          )}
          {onProduct && (
            <button type="button" className={s.menuItem} onClick={() => (close(), onProduct())}>
              <Icon name="product" size={15} />
              <span>Ask the product</span>
            </button>
          )}
          <button type="button" className={s.menuItem} onClick={() => (onTheme(), close())}>
            <Icon name="theme" size={15} />
            <span>{themeLabel}</span>
          </button>
          {logout !== undefined && (
            <SignOut href={logout} className={s.menuItem}>
              <Icon name="user" size={15} />
              <span>{deployment?.signOut ?? "Sign out"}</span>
            </SignOut>
          )}
        </div>
      )}
    </Drop>
  );
}
