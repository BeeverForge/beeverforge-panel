// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#364. What the server says this deployment does not offer reaches every page from one
// place, by the vocabulary's own keys. The gate is the real one; the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsGate } from "../app/WordsGate";
import { READ, WORDS } from "../testing/words";
import { Refusal } from "./http";
import { readyFor, useOffers } from "./offers";
import { keys } from "./queries";
import { readWords } from "./words";

const ALL = READ.not_offered.map(({ key }) => key);
const TELL = "Tell the platform team.";
const COMMAND = "It is held. Run `beeverforge doctor borea`.";
/** The vocabulary of a core up to 0.4.3. */
const OLDER: Partial<typeof READ> = { ...READ };
delete OLDER.not_offered;

function Page() {
  const { offers, shell, said } = useOffers();
  return <output>{JSON.stringify({ off: [...ALL, "a_later_one"].filter((key) => !offers(key)), shell, said: said(COMMAND), aside: said(COMMAND, true) })}</output>;
}

function open(who: Record<string, unknown> | undefined, vocabulary: typeof READ = READ) {
  const client = new QueryClient();
  client.setQueryData(keys.vocabulary, readWords(vocabulary));
  if (who) client.setQueryData(keys.whoami, { id: "ana", ...who });
  render(
    <QueryClientProvider client={client}>
      <WordsGate>
        <Page />
      </WordsGate>
    </QueryClientProvider>,
  );
  return JSON.parse(screen.getByRole("status").textContent!) as { off: string[]; shell: string | null; said: string; aside: string };
}

let warned: string[];
beforeEach(() => {
  warned = [];
  vi.spyOn(console, "warn").mockImplementation((said: string) => void warned.push(said));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const AS_TODAY = { off: [], shell: null, said: COMMAND, aside: COMMAND };

describe("what a deployment does not offer", () => {
  it("is each feature the server lists, and no other", () => {
    expect(ALL.length).toBeGreaterThan(3);
    for (const key of ALL) {
      expect(open({ not_offered: [key], shell_remedy: TELL }).off).toEqual([key]);
      cleanup();
    }
    expect(open({ not_offered: ALL, shell_remedy: TELL }).off).toEqual(ALL);
    expect(warned).toEqual([]);
  });

  it.each([
    ["that says nothing of it", {}, READ],
    ["that lists nothing", { not_offered: [] }, READ],
    ["that lists no list", { not_offered: "preview" }, READ],
    ["that has not answered", undefined, READ],
    ["of before it could say", {}, OLDER as typeof READ],
  ])("is nothing by a server %s", (_what, who, vocabulary) => {
    expect(open(who, vocabulary)).toEqual(AS_TODAY);
    expect(warned).toEqual([]);
  });

  it("leaves out a value the vocabulary does not have, and says so once", () => {
    for (const id of ["ana", "bia"]) {
      expect(open({ id, not_offered: ["a_later_one", ALL[0]!] }).off).toEqual([ALL[0]]);
      cleanup();
    }
    expect(warned).toEqual(['The server says this deployment does not offer "a_later_one", which its vocabulary does not have: ignored.']);
  });
});

describe("a command, where the people here cannot run one", () => {
  const cannot = { not_offered: ["shell_remedy"], shell_remedy: TELL };
  // The page's own read of `whoami` does it.
  beforeAll(() => readyFor(cannot));

  it.each([
    ["is read in no sentence before `whoami` is answered, and in every one from then on", cannot, `It is held. ${TELL}`],
    ["needs nothing loaded to be read where the server leaves out something else", { not_offered: ["preview"] }, COMMAND],
  ])("%s", async (_, who, after) => {
    vi.resetModules();
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ id: "ana", ...who }), { headers: { "content-type": "application/json" } }));
    try {
      const [{ q }, { offersOf }] = [await import("./queries"), await import("./offers")];
      const said = () => offersOf(WORDS, cannot).said(COMMAND);
      expect(said()).toBe(COMMAND);
      await new QueryClient().fetchQuery(q.whoami());
      expect(said()).toBe(after);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("gives way to the server's sentence, in what it says and in what it refuses with", () => {
    expect(open(cannot)).toEqual({ off: ["shell_remedy"], shell: TELL, said: `It is held. ${TELL}`, aside: "It is held." });
    expect(new Refusal(409, { detail: COMMAND }).message).toBe(`It is held. ${TELL}`);
    cleanup();
    open({});
    expect(new Refusal(409, { detail: COMMAND }).message).toBe(COMMAND);
  });

  it("goes without one where the server sent none", () => {
    expect(open({ not_offered: ["shell_remedy"] })).toMatchObject({ shell: "", said: "It is held." });
  });

  it("stays while the server does not list it, whatever sentence it sends", () => {
    expect(open({ shell_remedy: TELL })).toEqual(AS_TODAY);
  });
});

it("is no part a server has to have", () => {
  expect(readWords(OLDER as typeof READ).notOffered.size).toBe(0);
  expect([...WORDS.notOffered]).toEqual(ALL);
});
