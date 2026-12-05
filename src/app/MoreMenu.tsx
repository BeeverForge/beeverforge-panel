// Where a top bar has no room for them: the theme, signing out and, inside a line, the way to the
// floor, each by name.
import { Link } from "@tanstack/react-router";
import { Drop } from "../ui/Drop";
import { Icon } from "../ui/Icon";
import s from "./linebar.module.css";

interface Props {
  themeLabel: string;
  onTheme: () => void;
  logout: string | undefined;
  /** Who is signed in and a narrowed credential's scopes; empty when not known. */
  identity?: string;
  floor: boolean;
  /** When the bar shows it. */
  className?: string;
}

export function MoreMenu({ themeLabel, onTheme, logout, identity, floor, className }: Props) {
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
          {identity && <div className={s.menuWho}>Signed in as {identity}</div>}
          {floor && (
            <Link to="/" className={s.menuItem} onClick={close}>
              <Icon name="line" size={15} />
              <span>The floor</span>
            </Link>
          )}
          <button type="button" className={s.menuItem} onClick={() => (onTheme(), close())}>
            <Icon name="theme" size={15} />
            <span>{themeLabel}</span>
          </button>
          {logout && (
            <a className={s.menuItem} href={logout}>
              <Icon name="user" size={15} />
              <span>Sign out</span>
            </a>
          )}
        </div>
      )}
    </Drop>
  );
}
