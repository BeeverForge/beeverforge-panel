import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import s from "./ui.module.css";
import { Icon, type IconName } from "./Icon";
import { useReason } from "./useReason";

type Tier = "primary" | "plain" | "quiet";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tier?: Tier;
  size?: "sm" | "md";
  icon?: IconName;
  busy?: boolean;
  /** Why this person may not use it, in the server's words (#332). For a button whose absence would mislead:
   *  it stays in its place and in the tab order, does nothing, and says this. Any other is not drawn. */
  refused?: string;
  children?: ReactNode;
}

/** Three tiers, never more: primary decides, plain redirects, quiet ends or dismisses. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { tier = "plain", size = "md", icon, busy, refused, className, children, disabled, ...rest },
  ref,
) {
  const reason = useReason(refused);
  // None of what it would do, a menu it would open on the press included, and no title over its reason.
  const does = refused === undefined ? rest : Object.fromEntries(Object.entries(rest).filter(([name]) => !/^(on[A-Z]|title$)/.test(name)));
  const cls = [
    s.btn,
    tier === "primary" && s.primary,
    tier === "quiet" && s.quiet,
    size === "sm" && s.sm,
    !children && icon && s.icon,
    busy && s.busy,
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <>
      <button ref={ref} type="button" className={cls} disabled={refused === undefined && (disabled || busy)} aria-busy={busy || undefined} {...does} {...reason.props}>
        {busy ? <span className={s.spinner} aria-hidden="true" /> : icon ? <Icon name={icon} size={14} /> : null}
        {children}
      </button>
      {reason.said}
    </>
  );
});

export type Tone = "run" | "ok" | "alarm" | "clock" | "idle";

export function Dot({ tone = "idle", pulse = false, label }: { tone?: Tone; pulse?: boolean; label?: string }) {
  return (
    <i
      className={s.dot}
      data-tone={tone}
      data-pulse={pulse}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

export function Chip({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span className={s.chip} title={title}>
      {children}
    </span>
  );
}

export function Skeleton({ w = "100%", h = 12, r, style }: { w?: number | string; h?: number | string; r?: number; style?: React.CSSProperties }) {
  return <span className={s.sk} aria-hidden="true" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

/** A sentence that stands where content would be: unread (`tone="alarm"`) is never drawn as empty. */
export function Note({ children, tone, icon, role }: { children: ReactNode; tone?: "alarm"; icon?: IconName; role?: "alert" }) {
  return (
    <div className={s.note} data-tone={tone} role={role ?? (tone === "alarm" ? "status" : undefined)}>
      {icon && <Icon name={icon} size={15} />}
      <div>{children}</div>
    </div>
  );
}

export { s as uiStyles };
