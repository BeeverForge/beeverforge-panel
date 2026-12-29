// Dictation into a message box (#226): what is heard is written in it, as typing would, and is the person's to
// correct and to send. The microphone is opened by a press and by nothing else, and never listens where nobody can
// see that it does. Where the audio goes is `speech.ts`'s to hold.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { getReady, languageHere, listen, whyNone, type Language, type Listening } from "./speech";

type Box = HTMLTextAreaElement | HTMLInputElement;

/** Written with no blanks between words. */
const UNSPACED = /^(ja|zh|yue|th|lo|km|my)\b/;

/** Puts words in the box where its caret is, and never over any. The box is told of it as of typing, so it keeps its
 *  draft and grows by its own rules. */
function writeIn(box: Box, words: string, tag: string) {
  const said = words.trim();
  const at = box.selectionEnd ?? box.value.length;
  const [before, after] = [box.value.slice(0, at), box.value.slice(at)];
  const apart = !UNSPACED.test(tag);
  const lead = apart && /[^\s([{"'\u201c\u2018\u00ab-]$/.test(before) && !/^[,.;:!?]/.test(said) ? " " : "";
  const trail = apart && /^[\p{L}\p{N}]/u.test(after) ? " " : "";
  box.setRangeText(lead + said + trail, at, at, "end");
  box.dispatchEvent(new Event("input", { bubbles: true }));
  // Unless it has the focus, a box does not follow its caret.
  if (!after) box.scrollTop = box.scrollHeight;
}

const OFF = "The microphone is off.";
const OUT_OF_SIGHT = "The microphone was turned off, because this was out of sight.";
const LAST_WORDS = "The last words are being written.";
const WRITTEN = "Check what was written before you send it.";
const NOTHING_HEARD = "Nothing was heard.";

/** What each error of the browser's is to a person. Any other one stopped it before its end. */
const FAILED: Record<string, string> = {
  "not-allowed": "The microphone is blocked for this page. Allow it in the browser's site settings, or ask who manages this browser, then press Dictate again. You can still type.",
  "audio-capture": "No microphone could be used. Connect one, then press Dictate again. You can still type.",
  "service-not-allowed": "The browser did not start dictation on this device. Press Dictate to try again.",
};
FAILED["language-not-supported"] = FAILED["service-not-allowed"]!;
const BROKE_OFF = "Dictation stopped before its end. What it wrote is in the box. Press Dictate to go on.";

export interface Dictation {
  at: "idle" | "preparing" | "opening" | "listening";
  /** Why this browser has none: known at once of one that never can, and otherwise from the first press on. */
  none: string;
  /** What it says for itself, and whether that is of something that failed. "" where it has nothing to say. */
  says: string;
  failed: boolean;
  /** What is heard and may still change. */
  heard: string;
  press: () => void;
  /** The message is on its way: the microphone is closed, and what comes late is not the next one's. */
  end: () => void;
}

/** `offered` is whether the person may write in the box, and `away` whether something covers it. */
export function useDictation(box: RefObject<Box | null>, { offered, away = false }: { offered: boolean; away?: boolean }): Dictation {
  const [at, setAt] = useState<Dictation["at"]>("idle");
  const [none, setNone] = useState(whyNone);
  const [{ says, failed }, setSaid] = useState({ says: "", failed: false });
  const [heard, setHeard] = useState("");
  const say = (says: string, failed = false) => setSaid({ says, failed });

  const open = useRef<Listening | null>(null);
  /** What the microphone was closed by, for what is said of it at its end. */
  const closed = useRef(OFF);
  /** The offer that a press was made under. What it asked of the browser can be answered after that is over. */
  const offer = useRef<object | null>(null);

  useEffect(() => {
    if (!offered) return;
    offer.current = {};
    return () => {
      offer.current = null;
      open.current?.abort();
      open.current = null;
      setAt("idle");
      setHeard("");
      say("");
    };
  }, [offered]);

  const stop = useCallback((because: string) => {
    if (!open.current) return;
    closed.current = because;
    setAt("idle");
    say(`${because} ${LAST_WORDS}`);
    open.current.stop();
  }, []);
  const on = at === "opening" || at === "listening";
  useEffect(() => {
    if (!on) return;
    const seen = () => (away || document.hidden) && stop(OUT_OF_SIGHT);
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [on, away, stop]);

  function begin({ tag, name }: Language) {
    let wrote = false;
    closed.current = OFF;
    setAt("opening");
    say("Opening the microphone. The browser may ask you to allow it.");
    const mine = listen(tag, {
      opened() {
        setAt("listening");
        say(`Listening in ${name}. Press Dictate again to stop.`);
      },
      wrote(words) {
        if (!words.trim() || !box.current) return;
        wrote = true;
        writeIn(box.current, words, tag);
      },
      hears: setHeard,
      ended(error) {
        open.current = null;
        setAt("idle");
        setHeard("");
        // A silence ends it too, and is no failure.
        if (!error || error === "no-speech") return say(`${closed.current} ${wrote ? WRITTEN : NOTHING_HEARD}`);
        say(FAILED[error] ?? BROKE_OFF, true);
      },
    });
    open.current = mine;
  }

  async function press() {
    if (at === "preparing") return;
    if (on) return stop(OFF);
    // One that was stopped and whose last words did not come yet.
    open.current?.abort();
    open.current = null;
    setHeard("");
    const under = offer.current;
    const found = await languageHere();
    if (!under || offer.current !== under) return;
    if (typeof found === "string") {
      setNone(found);
      return say(found, true);
    }
    if (found.ready) return begin(found);
    setAt("preparing");
    say(`The browser is getting ${found.name} ready, and may be downloading it. You can type meanwhile.`);
    const ready = await getReady(found.tag);
    if (offer.current !== under) return;
    setAt("idle");
    // The microphone waits for a press of its own: a download can end long after the person looked away.
    say(ready ? `${found.name} is ready. Press Dictate to start.` : `The browser did not get ${found.name} ready. Press Dictate to try again.`, !ready);
  }

  function end() {
    if (at === "preparing") return;
    open.current?.abort();
    open.current = null;
    setAt("idle");
    setHeard("");
    say("");
  }

  return { at, none, says, failed, heard, press: () => void press(), end };
}
