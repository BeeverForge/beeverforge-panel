// Which question a row has open (`AskInPlace.tsx`), and where the focus goes once it is gone.
import { useEffect, useRef, useState } from "react";
import { focusKey } from "../../ui/returnFocus";

/** Nothing holds the focus: what held it was taken off the page, or disabled under it. */
export const focusLost = () => !document.activeElement || document.activeElement === document.body;

/** The question one row has open, if any. `end` closes it and names, by its `data-focus-key`, where
 *  the focus it held goes: back to the control that asked, or to one that outlives the answer.
 *  `still` is whether what a question asks is the person's to do now (#335): one that is not closes by
 *  itself, and the focus it held goes to `home`, since the control that asked is gone too. */
export function useQuestion<T extends string>(still: (asked: T) => boolean, home: string) {
  const [asked, ask] = useState<T | "">("");
  const [withdrawn, setWithdrawn] = useState(0);
  if (asked && !still(asked)) {
    ask("");
    setWithdrawn(withdrawn + 1);
  }
  useEffect(() => {
    if (withdrawn && focusLost()) focusKey(home);
  }, [withdrawn, home]);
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
