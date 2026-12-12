// The panel's edge (#225), the one control that widens or narrows the product's panel.
import { useCallback, useRef, useState } from "react";
import { PANEL } from "./frame";
import s from "./product.module.css";

/** The panel's edge: dragged with a pointer, or moved with the arrow keys once it has focus (16 px a
 *  press, 64 with Shift; Home and End for the narrowest and the widest; Enter for 440 px). */
export function ResizeHandle({ width, max, onWidth, onDone }: { width: number; max: number; onWidth: (w: number) => void; onDone: (w: number) => void }) {
  const from = useRef<{ x: number; w: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const clamp = useCallback((w: number) => Math.round(Math.max(PANEL.min, Math.min(max, w))), [max]);
  const set = (w: number) => {
    const next = clamp(w);
    onWidth(next);
    onDone(next);
  };
  return (
    // A separator that takes focus is a widget, ARIA's window splitter, which the lint's role list
    // counts as static: it has a value and is moved by the keyboard (WCAG 2.1.1, 2.5.7).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      className={s.handle}
      role="separator"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      aria-orientation="vertical"
      aria-controls="product-panel"
      aria-label="Resize the panel"
      aria-valuemin={PANEL.min}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={`The panel is ${width} pixels wide`}
      data-dragging={dragging || undefined}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, w: width };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        // The panel is on the right: moving its edge left widens it.
        if (from.current) onWidth(clamp(from.current.w + from.current.x - e.clientX));
      }}
      onPointerUp={(e) => {
        if (!from.current) return;
        const next = clamp(from.current.w + from.current.x - e.clientX);
        from.current = null;
        setDragging(false);
        set(next);
      }}
      onPointerCancel={() => {
        from.current = null;
        setDragging(false);
      }}
      onDoubleClick={() => set(PANEL.start)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const by = ({ ArrowLeft: step, ArrowUp: step, ArrowRight: -step, ArrowDown: -step } as Record<string, number>)[e.key];
        if (by) set(width + by);
        else if (e.key === "Home") set(PANEL.min);
        else if (e.key === "End") set(max);
        else if (e.key === "Enter") set(PANEL.start);
        else return;
        e.preventDefault();
      }}
    >
      <i aria-hidden="true" />
    </div>
  );
}
