// What was pressed goes from the page, or is disabled, once the server refuses it (#338). The focus it held
// goes to what stays, so that a keyboard is not sent back to the top of the page.
import { useEffect, useRef } from "react";
import { focusLost } from "./returnFocus";

/** `ref` goes on what stays, which is given the focus the refused control held: as `refused` is said, and
 *  when the control goes later, with the new answer. A focus the person took elsewhere is theirs. */
export function useFocusKept<T extends HTMLElement>(refused: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!refused) return;
    if (focusLost()) ref.current?.focus();
    let held = document.activeElement;
    const follow = () => (held = document.activeElement);
    // Watched, and not worked out at a render: the control may be another component's.
    const gone = new MutationObserver(() => {
      if (held !== document.body && focusLost()) ref.current?.focus();
      follow();
    });
    gone.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
    document.addEventListener("focusin", follow);
    return () => {
      gone.disconnect();
      document.removeEventListener("focusin", follow);
    };
  }, [refused]);
  return ref;
}
