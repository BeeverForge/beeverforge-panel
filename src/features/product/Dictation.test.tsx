// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#226. Dictation in the product's message box: the words are the draft of the
// conversation they were said in, they go when the person sends them and not before, and the microphone is off once
// that conversation is left. The page and the control are the real ones; the server, the conversation and the
// browser's recogniser (`src/testing/speech.ts`) are stand-ins. What the control does by itself is
// `src/ui/Dictate.test.tsx`'s, and who is offered it `ProductMay.test.tsx`'s.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mayDoAll } from "../../testing/mayDoAll";
import { fakeSpeech, type Speech } from "../../testing/speech";
import { ProductPage } from "./ProductPage";

const server = vi.hoisted(() => ({ said: [] as string[], project: "", n: 0 }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({ accept: [".txt"], max_bytes: 1000, max_per_message: 2 }) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => ({ ok: true, message: "", data: name === "product_sessions" ? { keyed: true, sessions: [{ session: "s1", title: "Month-end", last: "Which week?", last_ts: "2026-12-04T10:00:00Z" }] } : {} }),
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new1",
  useProductConversation: () => ({ turns: [], presence: { state: "idle" }, ready: true, readers: "own", earlier: false, refusal: "", staged: null, setStaged: () => {}, note: () => {}, say: (text: string) => (server.said.push(text), true), loadEarlier: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: server.project }),
}));

let speech: Speech;
const settled = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const box = () => screen.getByLabelText<HTMLTextAreaElement>(/^Message /);
const mic = () => screen.getByRole("button", { name: "Dictate" });
const press = async () => {
  fireEvent.click(mic());
  await settled();
};
const hears = (words: string, final = false) => act(() => speech.hears(words, final));
const conversation = async (name: RegExp) => {
  fireEvent.click(await screen.findByRole("button", { name }));
  await settled();
};

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem("bf.prod.room", "0");
  Element.prototype.scrollTo = () => {};
  vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  speech = fakeSpeech();
  // A draft outlives the page, so each test has a product of its own.
  Object.assign(server, { said: [], project: `borea-${server.n++}` });
  render(
    <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
      <ProductPage />
    </QueryClientProvider>,
  );
  await settled();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const name of ["SpeechRecognition", "speech"]) delete (window as unknown as Record<string, unknown>)[name];
});

it("fills the box, and the message goes when the person sends it", async () => {
  fireEvent.input(box(), { target: { value: "For Finance:" } });
  await press();
  hears("the week as a file.", true);
  expect(box().value).toBe("For Finance: the week as a file.");
  expect(server.said).toEqual([]);
  hears("and by fri");
  fireEvent.keyDown(box(), { key: "Enter" });
  hears("And by Friday.", true);
  expect(server.said).toEqual(["For Finance: the week as a file."]);
  expect([box().value, mic().getAttribute("aria-pressed"), speech.started[0]!.state]).toEqual(["", "false", "over"]);
});

it("is the draft of the conversation it was said in, and ends with it", async () => {
  await press();
  hears("Close the books", true);
  hears("on fri");
  await conversation(/^Month-end/);
  hears("On Friday.", true);
  expect([box().value, mic().getAttribute("aria-pressed"), speech.started[0]!.state]).toEqual(["", "false", "over"]);
  await conversation(/^Your first conversation|^Your conversation|^Draft|Close the books/);
  expect(box().value).toBe("Close the books");
});

it("lets the composer say first that a file is still on its way", async () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  await press();
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "notes.txt", { type: "text/plain" })] } });
  await waitFor(() => expect(screen.getByRole("list", { name: "Files for this message" }).textContent).toContain("sending"));
  hears("Read this.", true);
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(screen.getByText("Wait for the files to finish sending.")).toBeTruthy();
  expect([server.said, box().value, mic().getAttribute("aria-pressed")]).toEqual([[], "Read this.", "true"]);
});
