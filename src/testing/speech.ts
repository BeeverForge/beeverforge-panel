// A browser's speech recogniser, for the tests of dictation (#226): the Web Speech API as its draft of October
// 2026 has it, with its words and its microphone in the test's hands. The unit tests call `fakeSpeech`, and the
// browser's hand it to `page.addInitScript`: so it uses nothing from outside its own body.

type State = "unavailable" | "downloadable" | "downloading" | "available";

export interface Speech {
  /** What the browser holds of each language. One that is not named it cannot recognise on the device. */
  langs: Record<string, State>;
  /** What opening the microphone comes to: heard, or the error the browser gives. "real" opens the
   *  browser's own microphone, so what is allowed there and what is blocked is the browser's to say. "waits" is its question,
   *  not answered yet. */
  mic: "allowed" | "real" | "waits" | "not-allowed" | "audio-capture" | "service-not-allowed";
  /** Whether what it holds is said at once, or once the test `answers`. */
  slow: boolean;
  answers: () => void;
  /** What a download comes to; `null` is one that lasts until `arrives`. */
  download: boolean | null;
  arrives: (got: boolean) => void;
  /** Each thing asked of `available` and `install`. */
  looked: Record<string, unknown>[];
  installed: Record<string, unknown>[];
  /** Each recogniser started, and what became of it. */
  started: { lang: string; continuous: boolean; interimResults: boolean; processLocally: boolean; state: "opening" | "on" | "stopping" | "over" }[];
  /** Says words to the one that listens: heard so far, or `final`. */
  hears: (words: string, final?: boolean) => void;
  /** Ends it as the browser does: with an error, or by itself. */
  ends: (error?: string) => void;
}

declare global {
  interface Window {
    speech: Speech;
  }
}

export function fakeSpeech(given: Partial<Speech> = {}): Speech {
  let now: Pick<Recogniser, "hear" | "finish"> | null = null;
  const speech: Speech = {
    langs: { "en-US": "available" },
    mic: "allowed",
    slow: false,
    answers: () => {},
    download: true,
    arrives: () => {},
    looked: [],
    installed: [],
    started: [],
    hears: (words, final = false) => now?.hear(words, final),
    ends: (error) => now?.finish(error),
    ...given,
  };

  /** Read first, because Chromium without a window has no way to refuse: it hands the microphone to everybody. */
  const microphone = async () => {
    if ((await navigator.permissions.query({ name: "microphone" as PermissionName })).state === "denied") throw new DOMException("", "NotAllowedError");
    return navigator.mediaDevices.getUserMedia({ audio: true });
  };

  class Recogniser extends EventTarget {
    lang = "";
    continuous = false;
    interimResults = false;
    onstart: (() => void) | null = null;
    onresult: ((e: unknown) => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    // On the prototype, as an interface's attribute is: what a browser that has it is known by.
    #local = false;
    get processLocally() {
      return this.#local;
    }
    set processLocally(on: boolean) {
      this.#local = on;
    }
    #run: Speech["started"][number] | null = null;
    #results: { transcript: string; final: boolean }[] = [];
    #tracks: MediaStreamTrack[] = [];

    static async available(options: { langs: string[]; quality?: string }): Promise<State> {
      speech.looked.push(options);
      if (speech.slow) await new Promise<void>((done) => (speech.answers = done));
      // As Chromium 159 and Edge 159 answer: a better one than the least is behind a setting that is off.
      if (options.quality && options.quality !== "command") return "unavailable";
      return speech.langs[options.langs[0]!] ?? "unavailable";
    }
    static async install(options: { langs: string[] }): Promise<boolean> {
      speech.installed.push(options);
      const lang = options.langs[0]!;
      if (speech.download === null) speech.langs[lang] = "downloading";
      const got = speech.download ?? (await new Promise<boolean>((arrives) => (speech.arrives = arrives)));
      speech.langs[lang] = got ? "available" : "downloadable";
      return got;
    }

    start() {
      if (this.#run) throw new DOMException("recognition has already started", "InvalidStateError");
      this.#run = { lang: this.lang, continuous: this.continuous, interimResults: this.interimResults, processLocally: this.#local, state: "opening" };
      speech.started.push(this.#run);
      now = { hear: (words, final) => this.hear(words, final), finish: (error) => this.finish(error) };
      if (speech.mic === "waits") return;
      void (speech.mic === "real" ? microphone() : Promise.resolve(null)).then(
        (stream) => {
          this.#tracks = stream?.getTracks() ?? [];
          if (this.#run?.state !== "opening") return this.finish();
          if (speech.mic !== "allowed" && speech.mic !== "real") return this.finish(speech.mic);
          this.#run.state = "on";
          this.onstart?.();
        },
        (refused: DOMException) => this.finish(refused.name === "NotAllowedError" ? "not-allowed" : "audio-capture"),
      );
    }
    /** The microphone is closed at once; the last words, and the end, are the test's to give. */
    stop() {
      if (this.#run?.state === "on") this.#run.state = "stopping";
      this.#tracks.forEach((t) => t.stop());
    }
    abort() {
      this.finish();
    }

    hear(words: string, final: boolean) {
      if (!this.#run || this.#run.state === "opening" || this.#run.state === "over") return;
      const last = this.#results.at(-1);
      if (last && !last.final) this.#results.pop();
      this.#results.push({ transcript: words, final });
      // A list of its own shape, with no array's methods.
      const results = Object.assign({ length: this.#results.length }, this.#results.map(({ transcript, final }) => Object.assign({ length: 1, isFinal: final }, [{ transcript, confidence: 1 }])));
      this.onresult?.({ resultIndex: this.#results.length - 1, results });
    }
    finish(error?: string) {
      if (!this.#run || this.#run.state === "over") return;
      this.#run.state = "over";
      this.#tracks.forEach((t) => t.stop());
      if (error) this.onerror?.({ error });
      this.onend?.();
    }
  }
  Object.assign(window, { speech, SpeechRecognition: Recogniser });
  return speech;
}
