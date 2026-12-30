// The box a line's cards run in, said beside its pickup switch: "the poller includes this line"
// and "the poller will refuse every card anyway" are one answer, and a line that splits them shows
// pickup on over a queue nothing takes (the old page's `boxChip`, `panel.html` 1998-2014).
import { useOffers } from "../../api/offers";
import type { BoxSaid } from "./box";
import s from "./floor.module.css";

/** The box's state on the floor, small: its word in its colour, and why on hover and to a reader. */
export function BoxMark({ box }: { box: BoxSaid }) {
  const { said } = useOffers();
  const reason = box.reason && said(box.reason);
  return (
    <span className={s.box} data-tone={box.tone} title={reason}>
      <i aria-hidden="true" />
      {box.word}
      {reason && <span className="sr-only"> — {reason}</span>}
    </span>
  );
}
