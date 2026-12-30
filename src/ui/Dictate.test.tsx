// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#226. A message can be dictated: what is heard is written in the box, for the
// person to correct and send, and it is turned into text ON THIS DEVICE OR NOT AT ALL. The recogniser is a
// stand-in in the shape of the Web Speech API's draft (`src/testing/speech.ts`); the control is the real one, on
// a box of a form as the composers have it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSpeech, type Speech } from "../testing/speech";
import { Dialog } from "./Dialog";
import { Dictate, DictationSaid } from "./Dictate";
import { Drop } from "./Drop";
import { useDictation } from "./useDictation";

let speech: Speech;
/** What was sent, and the box's text each time it told that it changed. */
let sent: string[];
let told: string[];

function Composer({ offered = true }: { offered?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const dictation = useDictation(box, { offered });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        sent.push(box.current!.value);
        box.current!.value = "";
        dictation.end();
      }}
    >
      <textarea aria-label="Message" ref={box} onInput={(e) => told.push(e.currentTarget.value)} />
      {offered && <Dictate dictation={dictation} />}
      <DictationSaid dictation={dictation} rest="Enter sends" />
      <button type="submit">Send</button>
    </form>
  );
}

const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message");
const mic = () => screen.getByRole("button", { name: "Dictate" });
const said = () => screen.getByRole("status").textContent;
const pressed = () => mic().getAttribute("aria-pressed");
const settled = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const press = async () => {
  fireEvent.click(mic());
  await settled();
};
const hears = (words: string, final = false) => act(() => speech.hears(words, final));
const ends = (error?: string) => act(() => speech.ends(error));
const states = () => speech.started.map(({ state }) => state);
async function open(given: Partial<Speech> = {}) {
  speech = fakeSpeech(given);
  const view = render(<Composer />);
  await settled();
  return view;
}
const languages = (...tags: string[]) => vi.spyOn(navigator, "languages", "get").mockReturnValue(tags);

beforeEach(() => {
  sent = [];
  told = [];
  languages("en-US");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const name of ["SpeechRecognition", "webkitSpeechRecognition", "speech"]) delete (window as unknown as Record<string, unknown>)[name];
});

describe("with the microphone allowed", () => {
  it("writes what is heard in the box and sends nothing", async () => {
    await open();
    expect([pressed(), said()]).toEqual(["false", "Enter sends"]);
    await press();
    expect([pressed(), said()]).toEqual(["true", "Listening in American English. Press Dictate again to stop."]);
    hears("close the books");
    expect(box().value, "words that may still change are not in the box").toBe("");
    expect(screen.getByText("close the books").getAttribute("aria-hidden"), "nor said one by one by a screen reader").toBe("true");
    hears("Close the books on Friday.", true);
    expect(screen.queryByText("close the books")).toBeNull();
    hears(" Then tell Ana.", true);
    expect(box().value).toBe("Close the books on Friday. Then tell Ana.");
    expect(told, "the box tells of it as of typing, so its draft is kept and it grows").toEqual(["Close the books on Friday.", "Close the books on Friday. Then tell Ana."]);
    expect(sent).toEqual([]);
  });

  it("stops on a second press, and still writes the last words", async () => {
    await open();
    await press();
    hears("and the");
    await press();
    expect([pressed(), states()]).toEqual(["false", ["stopping"]]);
    expect(said()).toBe("The microphone is off. The last words are being written.");
    hears("And the total.", true);
    ends();
    expect(box().value).toBe("And the total.");
    expect(said()).toBe("The microphone is off. Check what was written before you send it.");
    expect(sent).toEqual([]);
  });

  it("starts anew on the next press", async () => {
    await open();
    await press();
    hears("One.", true);
    await press();
    ends();
    await press();
    hears("Two.", true);
    expect(box().value).toBe("One. Two.");
    expect(states()).toEqual(["over", "on"]);
  });

  it("says that the browser may ask, and is let go of before it is answered", async () => {
    await open({ mic: "waits" });
    await press();
    expect([pressed(), said()]).toEqual(["true", "Opening the microphone. The browser may ask you to allow it."]);
    await press();
    expect([pressed(), states()]).toEqual(["false", ["over"]]);
  });

  it("is off once the message is sent, and writes nothing in the next one", async () => {
    await open();
    await press();
    hears("Is it built?", true);
    hears("and by");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    hears("And by whom?", true);
    expect(sent).toEqual(["Is it built?"]);
    expect([box().value, pressed(), said()]).toEqual(["", "false", "Enter sends"]);
    expect(states()).toEqual(["over"]);
  });
});

describe("what is in the box already", () => {
  const at = (value: string, caret: number) => {
    box().value = value;
    box().setSelectionRange(caret, caret);
  };
  it.each([
    ["at its end", "Ship it", 7, "today", "Ship it today", 13],
    ["in the middle", "Ship today", 5, "it all", "Ship it all today", 12],
    ["between two words that touch", "Shiptoday", 4, "it", "Ship it today", 8],
    ["at its start", "today", 0, "ship it", "ship it today", 8],
    ["before a mark of its own", "Ship it", 7, ", please", "Ship it, please", 15],
  ])("keeps it, and writes where the caret is: %s", async (_, value, caret, words, whole, after) => {
    await open();
    at(value, caret);
    await press();
    hears(words, true);
    expect([box().value, box().selectionStart, box().selectionEnd]).toEqual([whole, after, after]);
  });

  it("writes over nothing that is chosen", async () => {
    await open();
    box().value = "Ship it today";
    box().setSelectionRange(0, 7);
    await press();
    hears("or tomorrow", true);
    expect(box().value).toBe("Ship it or tomorrow today");
  });

  it("puts no blanks between the words of a language that has none", async () => {
    languages("ja-JP");
    await open({ langs: { "ja-JP": "available" } });
    await press();
    hears("今日", true);
    hears("出荷", true);
    expect(box().value).toBe("今日出荷");
  });

  it("leaves the focus where it is", async () => {
    await open();
    mic().focus();
    await press();
    hears("Ship it", true);
    expect(document.activeElement).toBe(mic());
  });
});

// THE RULE OF #226: no audio leaves the person's computer. A recogniser started without `processLocally` may send it
// to the browser's maker, and so may one that does not know the setting.
describe("on this device or not at all", () => {
  it("asks for that of everything it asks the browser, and of each recogniser it starts", async () => {
    await open({ langs: { "en-US": "downloadable" } });
    await press();
    await press();
    await press();
    await press();
    expect(speech.looked.length).toBeGreaterThan(2);
    for (const options of [...speech.looked, ...speech.installed]) expect(options).toEqual({ langs: ["en-US"], processLocally: true });
    expect(speech.installed).toHaveLength(1);
    expect(speech.started.map(({ processLocally, lang, continuous, interimResults }) => ({ processLocally, lang, continuous, interimResults }))).toEqual(Array(2).fill({ processLocally: true, lang: "en-US", continuous: true, interimResults: true }));
  });

  const NOWHERE = "This browser cannot turn speech into text on this device. The panel never sends your voice to an outside service, so there is no dictation here.";
  /** Each browser that would send the audio away, or has no recogniser. */
  const browsers: [string, () => void, string][] = [
    ["has no recogniser", () => void delete (window as unknown as Record<string, unknown>).SpeechRecognition, NOWHERE],
    [
      "has only the one with a vendor's prefix",
      () => {
        const it = window as unknown as Record<string, unknown>;
        it.webkitSpeechRecognition = it.SpeechRecognition;
        delete it.SpeechRecognition;
      },
      NOWHERE,
    ],
    ["does not know the setting", () => void delete (window as unknown as { SpeechRecognition: { prototype: Record<string, unknown> } }).SpeechRecognition.prototype.processLocally, NOWHERE],
    ["cannot say whether it is on the device", () => void delete (window as unknown as { SpeechRecognition: Record<string, unknown> }).SpeechRecognition.available, NOWHERE],
    ["gives the microphone to a secure page alone", () => vi.stubGlobal("isSecureContext", false), "Dictation needs a secure page: the browser gives the microphone only to a panel opened over https."],
  ];
  it.each(browsers)("starts nothing in a browser that %s, and says why", async (_, change, why) => {
    speech = fakeSpeech();
    change();
    render(<Composer />);
    await settled();
    expect(mic().getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(mic().getAttribute("aria-describedby")!)!.textContent).toBe(why);
    await press();
    expect([speech.started, speech.installed]).toEqual([[], []]);
    box().value = "Typed";
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(sent, "the box works as before").toEqual(["Typed"]);
  });

  it("starts nothing where the recogniser does not take the setting", async () => {
    await open();
    Object.defineProperty((window as unknown as { SpeechRecognition: { prototype: object } }).SpeechRecognition.prototype, "processLocally", { get: () => false, set: () => {} });
    await press();
    expect(speech.started).toEqual([]);
    expect([pressed(), said()]).toEqual(["false", "The browser did not start dictation on this device. Press Dictate to try again."]);
  });

  it("starts nothing where the browser has none of the person's languages on the device, and says so from the first press on", async () => {
    const why = "This browser cannot turn American English into text on this device. The panel never sends your voice to an outside service, so there is no dictation here.";
    await open({ langs: { "de-DE": "available" } });
    expect([mic().getAttribute("aria-disabled"), said()]).toEqual([null, "Enter sends"]);
    await press();
    expect([speech.started, speech.installed, said()]).toEqual([[], [], why]);
    expect(mic().getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(mic().getAttribute("aria-describedby")!)!.textContent).toBe(why);
    await press();
    expect([speech.started, speech.installed]).toEqual([[], []]);
  });

  // One build of Chromium loses the whole page to the question, and it is the one the browser tests run in.
  it("asks the browser nothing because a page was opened", async () => {
    await open();
    expect(speech.looked).toEqual([]);
    await press();
    expect(speech.looked).toHaveLength(1);
  });
});

describe("the language", () => {
  it.each([
    ["the first that the browser can recognise here, of those the person reads in", ["cy", "pt-BR", "en-US"], { "en-US": "available", "pt-BR": "available" }, "pt-BR", "Brazilian Portuguese"],
    ["the one most spoken of a language the browser has not as the person does", ["en-GB", "de-DE"], { "en-US": "available", "de-DE": "available" }, "en-US", "American English"],
    ["and that before the person's next language", ["pt-PT", "en-US"], { "en-US": "available", "pt-BR": "available" }, "pt-BR", "Brazilian Portuguese"],
  ] as const)("is %s", async (_, wanted, langs, lang, name) => {
    languages(...wanted);
    await open({ langs: { ...langs } });
    await press();
    expect(speech.started.map((s) => s.lang)).toEqual([lang]);
    expect(said()).toContain(`Listening in ${name}.`);
  });
});

describe("a language the browser has to get first", () => {
  it("is asked for by a press, and the microphone waits for another", async () => {
    await open({ langs: { "en-US": "downloadable" }, download: null });
    expect(speech.installed).toEqual([]);
    await press();
    expect(speech.installed).toHaveLength(1);
    expect([mic().getAttribute("aria-busy"), pressed(), said()]).toEqual(["true", "true", "The browser is getting American English ready, and may be downloading it. You can type meanwhile."]);
    act(() => speech.arrives(true));
    await settled();
    expect([mic().getAttribute("aria-busy"), pressed(), said()]).toEqual([null, "false", "American English is ready. Press Dictate to start."]);
    expect(speech.started, "the microphone is opened by a press alone").toEqual([]);
    await press();
    expect(states()).toEqual(["on"]);
  });

  it("is said not to have come, and can be asked for again", async () => {
    await open({ langs: { "en-US": "downloadable" }, download: false });
    await press();
    expect(said()).toBe("The browser did not get American English ready. Press Dictate to try again.");
    speech.download = true;
    await press();
    expect(said()).toBe("American English is ready. Press Dictate to start.");
  });

  it("is said not to have come where the browser refuses to get it", async () => {
    await open({ langs: { "en-US": "downloadable" } });
    (window as unknown as { SpeechRecognition: Record<string, unknown> }).SpeechRecognition.install = () => Promise.reject(new DOMException("no", "NotAllowedError"));
    await press();
    expect(said()).toBe("The browser did not get American English ready. Press Dictate to try again.");
  });
});

describe("when it cannot go on", () => {
  const BLOCKED = "The microphone is blocked for this page. Allow it in the browser's site settings, or ask who manages this browser, then press Dictate again. You can still type.";

  it("says that the microphone is blocked, and the box works as before", async () => {
    await open({ mic: "not-allowed" });
    await press();
    expect([pressed(), said()]).toEqual(["false", BLOCKED]);
    fireEvent.input(box(), { target: { value: "Typed instead" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(sent).toEqual(["Typed instead"]);
    // Allowed since, in the browser's settings: the next press is enough.
    speech.mic = "allowed";
    await press();
    expect([pressed(), said()]).toEqual(["true", "Listening in American English. Press Dictate again to stop."]);
  });

  it("says that there is no microphone", async () => {
    await open({ mic: "audio-capture" });
    await press();
    expect(said()).toBe("No microphone could be used. Connect one, then press Dictate again. You can still type.");
  });

  it("says that nothing was heard, and says it otherwise once something was", async () => {
    await open();
    await press();
    ends("no-speech");
    expect([pressed(), said()]).toEqual(["false", "The microphone is off. Nothing was heard."]);
    await press();
    hears("Ship it.", true);
    ends("no-speech");
    expect(said()).toBe("The microphone is off. Check what was written before you send it.");
  });

  it("keeps what was written when it fails in the middle", async () => {
    await open();
    await press();
    hears("Close the books.", true);
    hears("on fri");
    ends("network");
    expect([box().value, pressed(), said()]).toEqual(["Close the books.", "false", "Dictation stopped before its end. What it wrote is in the box. Press Dictate to go on."]);
    expect(screen.queryByText("on fri")).toBeNull();
  });

  it("asks again what the browser can do, once it did not start on the device", async () => {
    await open({ mic: "service-not-allowed" });
    await press();
    expect([pressed(), said()]).toEqual(["false", "The browser did not start dictation on this device. Press Dictate to try again."]);
    expect(mic().getAttribute("aria-disabled")).toBeNull();
    // The language is gone from the device since.
    speech.langs = {};
    await press();
    expect(speech.started).toHaveLength(1);
    expect(mic().getAttribute("aria-disabled")).toBe("true");
  });
});

describe("when nobody can see that it listens", () => {
  const LEFT = "The microphone was turned off, because this was out of sight.";

  it("is off once the page is hidden, with the last words written", async () => {
    await open();
    await press();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect([pressed(), states()]).toEqual(["false", ["stopping"]]);
    hears("Ship it.", true);
    ends();
    hidden.mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect([box().value, said(), states()]).toEqual(["Ship it.", `${LEFT} Check what was written before you send it.`, ["over"]]);
  });

  // THE PAGE'S OWN WORD FOR IT, and no box's: what it makes inert, as the product room does under its sheets, and
  // what a modal hides from assistive technology, as each of the panel's does (`Dialog`, `Drop`, Find).
  const nothing = () => {};
  const covers: [string, (covered: boolean) => ReactElement][] = [
    ["what makes the page under it inert", (covered) => <div inert={covered}><Composer /></div>],
    ["a drawer", (covered) => <><Composer /><Dialog open={covered} onOpenChange={nothing} title="#12" variant="drawer">Its run</Dialog></>],
    ["a dialog over the drawer the box is in", (covered) => <><Dialog open onOpenChange={nothing} title="The tech lead" variant="drawer"><Composer /></Dialog><Dialog open={covered} onOpenChange={nothing} title="Sure?">Yes</Dialog></>],
    // A modal leaves what is said live in reach, and hides what stands around it piece by piece.
    ["a dialog, on a page with something said live", (covered) => <><section><p aria-live="polite">Reviewing</p><Composer /></section><Dialog open={covered} onOpenChange={nothing} title="Sure?">Yes</Dialog></>],
  ];
  it.each(covers)("is off once the box is under %s", async (_, page) => {
    speech = fakeSpeech();
    const view = render(page(false));
    await settled();
    await press();
    expect(states()).toEqual(["on"]);
    view.rerender(page(true));
    await settled();
    expect(states()).toEqual(["stopping"]);
    ends();
    view.rerender(page(false));
    await settled();
    expect([pressed(), said()]).toEqual(["false", `${LEFT} Nothing was heard.`]);
  });

  it("is off once a list drops over the page", async () => {
    speech = fakeSpeech();
    render(<><Composer /><Drop label="More" width={200} trigger={<button type="button">More</button>}>{() => "Theme"}</Drop></>);
    await settled();
    await press();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    await settled();
    expect(states()).toEqual(["stopping"]);
  });

  it("is off once the person may not write, and once the page is left, and writes nothing after", async () => {
    const view = await open();
    await press();
    view.rerender(<Composer offered={false} />);
    hears("Late.", true);
    expect([states(), told]).toEqual([["over"], []]);
    view.rerender(<Composer />);
    await settled();
    expect(pressed()).toBe("false");
    await press();
    const kept = box();
    view.unmount();
    hears("Later.", true);
    expect([states(), told, kept.value]).toEqual([["over", "over"], [], ""]);
  });

  it("opens no microphone for a page left while the browser was still being asked", async () => {
    const view = await open();
    fireEvent.click(mic());
    view.unmount();
    await settled();
    expect(speech.started).toEqual([]);
  });

  it("opens no microphone once a language comes that was asked for on a page since left", async () => {
    const view = await open({ langs: { "en-US": "downloadable" }, download: null });
    await press();
    view.unmount();
    speech.arrives(true);
    await settled();
    expect(speech.started).toEqual([]);
  });
});

// What the browser is asked takes its time, and by then the press may be nobody's.
describe("a press that is withdrawn while the browser is asked", () => {
  const hide = (hidden: boolean) => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  };
  const page = (covered: boolean, offered = true) => <div inert={covered}><Composer offered={offered} /></div>;
  const OUT = "The microphone was turned off, because this was out of sight. Nothing was heard.";
  const GETTING = "The browser may still be getting American English ready. Press Dictate to go on.";
  /** Each way, and what is said after it of a press that waited for the language, and for a download. */
  const ways: [string, (view: ReturnType<typeof render>) => Promise<unknown>, string, string][] = [
    ["the message was sent", async () => fireEvent.click(screen.getByRole("button", { name: "Send" })), "Enter sends", "Enter sends"],
    ["it was pressed again", press, "The microphone is off. Nothing was heard.", GETTING],
    ["the page was hidden, and is back", async () => (hide(true), hide(false)), OUT, GETTING],
    ["the box was covered, and is not any more", async (view) => (view.rerender(page(true)), await settled(), view.rerender(page(false))), OUT, GETTING],
    ["the person might not write, and may again", async (view) => (view.rerender(page(false, false)), await settled(), view.rerender(page(false))), "Enter sends", "Enter sends"],
  ];
  async function begun(given: Partial<Speech>) {
    speech = fakeSpeech(given);
    const view = render(page(false));
    await settled();
    await press();
    return view;
  }

  it.each(ways)("opens no microphone: %s", async (_, withdraw, says) => {
    const view = await begun({ slow: true });
    expect([speech.looked.length, pressed()], "it can be withdrawn from the moment it is made").toEqual([1, "true"]);
    await withdraw(view);
    await settled();
    const then = [pressed(), said()];
    act(() => speech.answers());
    await settled();
    expect([speech.looked.length, speech.started]).toEqual([1, []]);
    expect([then, [pressed(), said()]]).toEqual([["false", says], ["false", says]]);
    // The next press is one of its own.
    speech.slow = false;
    await press();
    expect([pressed(), states()]).toEqual(["true", ["on"]]);
  });

  it.each(ways)("says nothing of a language that comes later: %s", async (_, withdraw, __, says) => {
    const view = await begun({ langs: { "en-US": "downloadable" }, download: null });
    expect([pressed(), mic().getAttribute("aria-busy")]).toEqual(["true", "true"]);
    await withdraw(view);
    await settled();
    expect([pressed(), mic().getAttribute("aria-busy"), said()]).toEqual(["false", null, says]);
    act(() => speech.arrives(true));
    await settled();
    expect([pressed(), said(), speech.started]).toEqual(["false", says, []]);
    // It is there now, so the next press listens.
    await press();
    expect(states()).toEqual(["on"]);
  });

  it("is not taken for the one made after it, whose own answer opens the microphone", async () => {
    await begun({ slow: true });
    const first = speech.answers;
    await press();
    await press();
    expect([speech.looked.length, pressed()]).toEqual([2, "true"]);
    act(() => first());
    await settled();
    expect(speech.started).toEqual([]);
    act(() => speech.answers());
    await settled();
    expect(states()).toEqual(["on"]);
  });

  it("nor is its download", async () => {
    await begun({ langs: { "en-US": "downloadable" }, download: null });
    const first = speech.arrives;
    await press();
    await press();
    expect([speech.installed.length, pressed()]).toEqual([2, "true"]);
    act(() => first(false));
    await settled();
    expect([pressed(), said()]).toEqual(["true", "The browser is getting American English ready, and may be downloading it. You can type meanwhile."]);
    act(() => speech.arrives(true));
    await settled();
    expect([pressed(), said()]).toEqual(["false", "American English is ready. Press Dictate to start."]);
  });

  it("asks nothing more of the browser once it is", async () => {
    await begun({ slow: true, langs: { "en-US": "downloadable" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    act(() => speech.answers());
    await settled();
    expect(speech.installed).toEqual([]);
  });
});

it("listens for one box at a time", async () => {
  speech = fakeSpeech();
  render(
    <>
      <Composer />
      <Composer />
    </>,
  );
  await settled();
  const [one, two] = screen.getAllByRole("button", { name: "Dictate" });
  fireEvent.click(one!);
  await settled();
  fireEvent.click(two!);
  await settled();
  expect(states()).toEqual(["stopping", "on"]);
});
