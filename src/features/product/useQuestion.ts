// Which question a row has open (`AskInPlace.tsx`), and where the focus goes once it is gone.
import { useEffect, useRef, useState } from "react";
import { focusKey, focusLost } from "../../ui/returnFocus";

/** The question one row has open, if any. `end` closes it and names, by its `data-focus-key`, where
 *  the focus it held goes: back to the control that asked, or to one that outlives the answer.
 *  `still` is whether what a question asks is the person's to do now (#335): one that is not closes by
 *  itself, and the focus it held goes to `home`, since the control that asked is gone too. ONE THE SERVER
 *  REFUSED STAYS (`refuse`), with its sentence and what was typed, until the person closes it (#338): `may`
 *  is then false once the new answer is a no, and nothing more is sent from it. */
export function useQuestion<T extends string>(still: (asked: T) => boolean, home: string) {
  const [asked, setAsked] = useState<T | "">("");
  const [refusal, refuse] = useState<unknown>(null);
  const ask = (what: T | "") => {
    refuse(null);
    setAsked(what);
  };
  const [withdrawn, setWithdrawn] = useState(0);
  const may = asked !== "" && still(asked);
  if (asked && !may && !refusal) {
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
    // What asked may be gone by now, with the person's right to ask it.
    if (key && focusLost() && !focusKey(key)) focusKey(home);
  });
  const end = (key: string) => {
    next.current = key;
    ask("");
  };
  return { asked, ask, end, may, refusal, refuse };
}
