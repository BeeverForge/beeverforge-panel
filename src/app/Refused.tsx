// What the server refused an act with, in its own words, where the act was asked (#338). IT OUTLIVES THE
// CONTROL: whoever draws it keeps it beside the control and not inside it, because the control goes once
// the server has said again what this person may do.
import { useEffect, type ReactNode } from "react";
import { uiStyles } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { useFocusKept } from "../ui/useFocusKept";
import { cameTo } from "./notDone";

/** `error` is what the act ended in, and nothing is drawn without one. `said` is the sentence where the
 *  page has more to say than the server did. */
export function Refused({ error, said, children }: { error: unknown; said?: string; children?: ReactNode }) {
  const ref = useFocusKept<HTMLDivElement>(error);
  // In a dialog it has just pushed down what is right under it, which is the button that was pressed: that is
  // brought back in sight, to press again (#286).
  useEffect(() => {
    const body = ref.current?.closest("[data-scrolls]");
    const under = ref.current?.nextElementSibling;
    if (body && under) body.scrollTop += Math.max(0, under.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom);
  }, [error, ref]);
  if (!error) return null;
  return (
    <div ref={ref} tabIndex={-1} className={uiStyles.note} data-tone="alarm" data-refused="" role="alert">
      <Icon name="alert" size={15} />
      <div>
        {said || cameTo(error)}
        {children}
      </div>
    </div>
  );
}
