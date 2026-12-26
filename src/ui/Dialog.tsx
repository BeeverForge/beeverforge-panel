// A dialog where focus must be protected (a release, a destructive stop, a text to write), and a
// drawer for reading beside the floor. Both escape their container and return focus on close.
import * as D from "@radix-ui/react-dialog";
import { useRef, type ReactNode } from "react";
import { rememberOpener, restoreFocus, type Opener } from "./returnFocus";
import s from "./dialog.module.css";
import { Icon } from "./Icon";
import { keepOpenForToasts } from "./toastPlace";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  variant?: "dialog" | "drawer";
  width?: number;
  /** A drawer whose body is a surface of its own (a conversation) that fills it, unpadded. Its width is
   *  the stylesheet's: 400px, and the whole screen on a phone. */
  fill?: boolean;
  /** Controls kept in the head, beside the close button, in sight however far the body is read. */
  tools?: ReactNode;
}

export function Dialog({ open, onOpenChange, title, description, children, variant = "dialog", width, fill = false, tools }: Props) {
  // There is no Radix trigger, so Radix would cancel the browser's own restore and focus nothing.
  // Remember what held focus as the dialog took it, and hand it back on close.
  const opener = useRef<Opener | null>(null);
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={s.scrim} />
        <D.Content
          className={variant === "drawer" ? s.drawer : s.dialog}
          data-fill={fill || undefined}
          style={width && !fill ? { width: `min(${width}px, calc(100vw - 24px))` } : undefined}
          onOpenAutoFocus={(e) => {
            opener.current = rememberOpener();
            // A form opens on the field it is for, marked `data-opens-here`; else Radix takes the first control.
            const first = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>("[data-opens-here]");
            if (!first) return;
            e.preventDefault();
            first.focus();
          }}
          onCloseAutoFocus={(e) => {
            const back = opener.current;
            opener.current = null;
            // Radix would focus a trigger that is not there, and focus would land on <body>.
            e.preventDefault();
            restoreFocus(back);
          }}
          onInteractOutside={keepOpenForToasts}
        >
          <header className={s.head}>
            <D.Title className={s.title}>{title}</D.Title>
            {tools}
            <D.Close className={s.close} aria-label="Close">
              <Icon name="close" size={14} />
            </D.Close>
          </header>
          {description ? <D.Description className={s.desc}>{description}</D.Description> : <D.Description className="sr-only">{typeof title === "string" ? title : "Details"}</D.Description>}
          {/* data-scrolls: the Toaster keeps it at its end when the toasts take room (toast.tsx). */}
          <div className={s.body} data-scrolls="" data-fill={fill || undefined}>
            {children}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className={s.actions}>{children}</div>;
}
