// A panel that drops from the control that opened it. It is a modal dialog, so focus moves into
// it, Escape and a click outside close it, and focus returns to the control.
import * as D from "@radix-ui/react-dialog";
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import s from "./drop.module.css";
import { keepOpenForToasts } from "./toastPlace";

interface Props {
  /** What the panel is, for assistive technology. */
  label: string;
  trigger: ReactElement;
  width: number;
  children: (close: () => void) => ReactNode;
}

export function Drop({ label, trigger, width, children }: Props) {
  const control = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ top: number; left: number; width: number } | null>(null);
  const change = (open: boolean) => {
    const from = control.current?.getBoundingClientRect();
    if (!open || !from) return setAt(null);
    const wide = Math.min(width, window.innerWidth - 24);
    setAt({ top: from.bottom + 6, left: Math.max(12, Math.min(from.left, window.innerWidth - wide - 12)), width: wide });
  };
  return (
    <D.Root open={Boolean(at)} onOpenChange={change}>
      <D.Trigger asChild ref={control}>
        {trigger}
      </D.Trigger>
      <D.Portal>
        <D.Overlay className={s.veil} />
        <D.Content
          className={s.drop}
          // Above the strip the toasts hold at the bottom where no column is free for them (#286).
          style={at ? { ...at, maxHeight: `calc(100dvh - ${at.top + 12}px - var(--toast-room, 0px))` } : undefined}
          aria-describedby={undefined}
          onInteractOutside={keepOpenForToasts}
        >
          <D.Title className="sr-only">{label}</D.Title>
          {children(() => setAt(null))}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
