// Speech into text, ON THIS DEVICE OR NOT AT ALL (#226). A browser's recogniser sends the audio to its maker's
// service unless it is told not to, and only some can be told: `processLocally` is the requirement that it stays
// here, and a browser that does not know the word takes it without a sound and sends the audio all the same. So
// this is the one file that names a recogniser or a microphone (`scripts/speech-guard.test.ts`), it starts none
// that does not know the word, and there is no other way to fall back to.
//
// Read from the Web Speech API's draft of 27 October 2026 (https://webaudio.github.io/web-speech-api/) and from MDN.
// Browsers that have it, by MDN's data in December 2026: Chrome from 139 and Firefox from 160, on a computer. They
// have it without a vendor's prefix; the prefixed one is the one that sends the audio away.

type Availability = "unavailable" | "downloadable" | "downloading" | "available";

interface Recogniser {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  onstart: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
/** TypeScript's own library does not have it. */
interface RecogniserClass {
  prototype: Recogniser;
  new (): Recogniser;
  available(of: ReturnType<typeof here>): Promise<Availability>;
  install(of: ReturnType<typeof here>): Promise<boolean>;
}

/** A language as it is asked about. Without a `quality`: `start()` goes by the recogniser's own, which is the lowest,
 *  and Chromium 159 and Edge 159 have no language at all for one asked for `dictation`. */
const here = (tag: string) => ({ langs: [tag], processLocally: true }) as const;

function recogniser(): RecogniserClass | null {
  const it = (window as { SpeechRecognition?: RecogniserClass }).SpeechRecognition;
  return it && typeof it.available === "function" && typeof it.install === "function" && "processLocally" in it.prototype ? it : null;
}

const NOT_SENT = "The panel never sends your voice to an outside service, so there is no dictation here.";

/** Why there is no dictation in this browser, whatever the language. "" where there may be. */
export function whyNone(): string {
  if (window.isSecureContext === false) return "Dictation needs a secure page: the browser gives the microphone only to a panel opened over https.";
  return recogniser() ? "" : `This browser cannot turn speech into text on this device. ${NOT_SENT}`;
}

export interface Language {
  tag: string;
  name: string;
  /** It can be listened in now. If not, the browser has to be asked to get it: it says so of one that is on the
   *  device too, until this site has asked, so that no site learns which languages a person has. */
  ready: boolean;
}

const nameOf = (tag: string) => new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? tag;

/** The language with the country most of its speakers are in: a browser that has no British English on the device has
 *  the American. */
function mostSpoken(tag: string): string {
  const { language, region } = new Intl.Locale(new Intl.Locale(tag).language).maximize();
  return region ? `${language}-${region}` : tag;
}
const wanted = () => (navigator.languages?.length ? navigator.languages : [navigator.language]);

/** The first language of the person's that this browser can recognise on the device, or why there is none. THE
 *  PERSON'S AND NOT THE PAGE'S: the panel is in English, and what is written to a role is in the writer's own.
 *  ASKED ON A PRESS ALONE, never because a page was opened: a Chromium built without the service behind it, as the
 *  one the browser tests run in is, loses the whole page to the question (159, December 2026). */
export async function languageHere(): Promise<Language | string> {
  const none = whyNone();
  if (none) return none;
  for (const tag of new Set(wanted().flatMap((one) => [one, mostSpoken(one)]))) {
    const at = await recogniser()!.available(here(tag)).catch(() => "unavailable");
    if (at !== "unavailable") return { tag, name: nameOf(tag), ready: at === "available" };
  }
  return `This browser cannot turn ${nameOf(wanted()[0]!)} into text on this device. ${NOT_SENT}`;
}

/** Has the browser get a language, which may be a download. It takes this from a press alone. */
export const getReady = (tag: string): Promise<boolean> => recogniser()!.install(here(tag)).catch(() => false);

export interface Listening {
  /** Closes the microphone. The last words still come, and then the end. */
  stop(): void;
  /** Closes it, and nothing more is told. */
  abort(): void;
}
interface Told {
  opened(): void;
  /** Words that will not change any more. */
  wrote(words: string): void;
  /** Words that still may: all that is heard and not written yet. */
  hears(words: string): void;
  /** It is over: by itself or once stopped, or with the error the browser gave. */
  ended(error?: string): void;
}

/** One microphone, for one box: a second one closes the first. */
let current: Listening | null = null;

export function listen(tag: string, to: Told): Listening {
  current?.stop();
  const it = new (recogniser()!)();
  let opened = false;
  let over = false;
  const end = (error?: string) => {
    if (over) return;
    over = true;
    if (current === listening) current = null;
    to.ended(error);
  };
  const listening: Listening = {
    stop() {
      if (opened) return it.stop();
      // Still being asked for: there are no last words, and the browser's question is withdrawn.
      it.abort();
      end();
    },
    abort() {
      over = true;
      if (current === listening) current = null;
      it.abort();
    },
  };
  it.lang = tag;
  it.continuous = true;
  it.interimResults = true;
  it.processLocally = true;
  it.onstart = () => {
    opened = true;
    if (!over) to.opened();
  };
  const written = new Set<number>();
  it.onresult = ({ resultIndex, results }) => {
    if (over) return;
    Array.from(results).forEach((result, n) => {
      if (n < resultIndex || !result.isFinal || written.has(n)) return;
      written.add(n);
      to.wrote(result[0]!.transcript);
    });
    to.hears(Array.from(results, (result) => (result.isFinal ? "" : result[0]!.transcript)).join(""));
  };
  it.onerror = ({ error }) => end(error);
  it.onend = () => end();
  current = listening;
  try {
    // Read back, because everything rests on it: one that did not take the word would send the audio away.
    if (!it.processLocally) end("service-not-allowed");
    else it.start();
  } catch {
    end("service-not-allowed");
  }
  return listening;
}
