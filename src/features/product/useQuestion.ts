// Which question a row has open (`AskInPlace.tsx`), and where the focus goes once it is gone.
import { useEffect, useRef, useState } from "react";
import { focusKey } from "../../ui/returnFocus";

/** Nothing holds the focus: what held it was taken off the page, or disabled under it. */
export const focusLost = () => !document.activeElement || document.activeElement === document.body;

/** The question one row has open, if any. `end` closes it and names, by its `data-focus-key`, where
 *  the focus it held goes: back to the control that asked, or to one that outlives the answer. */
export function useQuestion<T extends string>() {
  const [asked, ask] = useState<T | "">("");
  const next = useRef("");
  useEffect(() => {
    const key = next.current;
    next.current = "";
    // A person who has gone on elsewhere meanwhile keeps the focus they have.
    if (key && focusLost()) focusKey(key);
  });
  const end = (key: string) => {
    next.current = key;
    ask("");
  };
  return { asked, ask, end };
}
