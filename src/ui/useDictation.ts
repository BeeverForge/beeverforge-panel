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

/** Under something modal, by the page's own word for it: every dialog, drawer, dropped list and the find box hides what
 *  is under it from assistive technology, and the product room makes it inert under its own. One that did neither
 *  would leave the box in use behind it. */
const COVERED = '[inert], [aria-hidden="true"]';

/** One press of the control. IT STANDS until what it began is over, or until it is withdrawn: by the next press, once
 *  the message is sent, when nobody can see the box, and where the person may not write any more. The browser takes
 *  its time to answer, so after each answer it is asked whether the press still stands. */
interface Press {
  /** The language that the browser is getting for it. */
  getting: string;
}

/** `offered` is whether the person may write in the box. */
export function useDictation(box: RefObject<Box | null>, { offered }: { offered: boolean }): Dictation {
  const [at, setAt] = useState<Dictation["at"]>("idle");
  const [none, setNone] = useState(whyNone);
  const [{ says, failed }, setSaid] = useState({ says: "", failed: false });
  const [heard, setHeard] = useState("");

  const standing = useRef<Press | null>(null);
  const open = useRef<Listening | null>(null);
  /** What the microphone was closed by, for what is said of it at its end. */
  const closed = useRef(OFF);

  const say = useCallback((says: string, failed = false) => setSaid({ says, failed }), []);
  /** The press is over, and this is what came of it. */
  const over = useCallback(
    (says: string, failed = false) => {
      standing.current = null;
      setAt("idle");
      say(says, failed);
    },
    [say],
  );
  const end = useCallback(() => {
    open.current?.abort();
    open.current = null;
    setHeard("");
    over("");
  }, [over]);
  useEffect(() => (offered ? end : undefined), [offered, end]);

  const withdraw = useCallback(
    (because: string) => {
      if (!standing.current) return;
      const { getting } = standing.current;
      if (getting) return over(`The browser may still be getting ${getting} ready. Press Dictate to go on.`);
      over(`${because} ${open.current ? LAST_WORDS : NOTHING_HEARD}`);
      closed.current = because;
      open.current?.stop();
    },
    [over],
  );
  const stands = at !== "idle";
  useEffect(() => {
    if (!stands) return;
    const look = () => (document.hidden || box.current?.closest(COVERED)) && withdraw(OUT_OF_SIGHT);
    look();
    document.addEventListener("visibilitychange", look);
    const covers = new MutationObserver(look);
    covers.observe(document, { subtree: true, attributeFilter: ["inert", "aria-hidden"] });
    return () => {
      document.removeEventListener("visibilitychange", look);
      covers.disconnect();
    };
  }, [stands, box, withdraw]);

  function begin({ tag, name }: Language) {
    let wrote = false;
    closed.current = OFF;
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
        setHeard("");
        // A silence ends it too, and is no failure.
        if (!error || error === "no-speech") return over(`${closed.current} ${wrote ? WRITTEN : NOTHING_HEARD}`);
        over(FAILED[error] ?? BROKE_OFF, true);
      },
    });
    // It can be over already.
    if (standing.current) open.current = mine;
  }

  async function press() {
    if (standing.current) return withdraw(OFF);
    // One that was stopped and whose last words did not come yet.
    end();
    const mine: Press = (standing.current = { getting: "" });
    setAt("opening");
    const found = await languageHere();
    if (standing.current !== mine) return;
    if (typeof found === "string") {
      setNone(found);
      return over(found, true);
    }
    if (found.ready) return begin(found);
    mine.getting = found.name;
    setAt("preparing");
    say(`The browser is getting ${found.name} ready, and may be downloading it. You can type meanwhile.`);
    const ready = await getReady(found.tag);
    if (standing.current !== mine) return;
    // The microphone waits for a press of its own: a download can end long after the person looked away.
    over(ready ? `${found.name} is ready. Press Dictate to start.` : `The browser did not get ${found.name} ready. Press Dictate to try again.`, !ready);
  }

  return { at, none, says, failed, heard, press: () => void press(), end };
}
