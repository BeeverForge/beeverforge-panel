// The control that dictates into a message box, and the line beside it that says what it is doing (#226).
import { Button, uiStyles } from "./Button";
import { Icon } from "./Icon";
import type { Dictation } from "./useDictation";
import s from "./dictate.module.css";

/** Where the browser cannot do it on the device it stays, off, and says why: a composer without it leaves a person to
 *  wonder, as #226 did. */
export function Dictate({ dictation: { at, none, press } }: { dictation: Dictation }) {
  const preparing = at === "preparing";
  return (
    <Button
      tier="quiet"
      className={`${uiStyles.icon} ${s.dictate}`}
      aria-label="Dictate"
      // From the press on, whatever it waits for: another one takes it back.
      aria-pressed={at !== "idle"}
      // Not `busy`, which disables it: whoever pressed it would lose the focus.
      aria-busy={preparing || undefined}
      title="Your voice stays on this device."
      refused={none || undefined}
      onClick={press}
    >
      {preparing ? <span className={uiStyles.spinner} aria-hidden="true" /> : <Icon name="mic" size={15} />}
    </Button>
  );
}

/** How much of what is being heard is shown: its end, which is what the person just said. */
const TAIL = 60;

/** What dictation says, and `rest` where it says nothing; `over` is what the composer has to say before either. A
 *  screen reader is told what the control is doing, and not each word as it changes. */
export function DictationSaid({ dictation: { none, says, failed, heard }, over = "", rest = "", className }: { dictation: Dictation; over?: string; rest?: string; className?: string }) {
  const words = over || says || rest;
  // Where there is no dictation there is nothing it will ever say.
  if (!words && none) return null;
  const hearing = !over && heard.trim();
  return (
    <span className={!words ? "sr-only" : words === says ? s.says : className} data-failed={(words === says && failed) || undefined}>
      <span role="status" className={hearing ? "sr-only" : undefined}>
        {words}
      </span>
      {hearing && <span aria-hidden="true">{hearing.length > TAIL ? `…${hearing.slice(-TAIL)}` : hearing}</span>}
    </span>
  );
}
