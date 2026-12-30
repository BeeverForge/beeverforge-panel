// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#366. The panel takes the theme the server says this person chose, keeps it for the
// next load, and gives way to a choice made here. The real gate reads it from the answer to `whoami`, which it
// never asks for itself; `public/theme.js`, which runs before the first paint, is held in scripts/themes.test.ts.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../api/queries";
import { pageLanguage } from "./language";
import { useTheme } from "./theme";
import { WordsGate } from "./WordsGate";

/** The words are never answered: the gate holds the page back, and takes the theme all the same. */
const server = vi.hoisted(() => ({ asked: [] as string[] }));
vi.mock("../api/http", async (original) => ({
  ...(await original<typeof import("../api/http")>()),
  get: async (path: string) => (server.asked.push(path), new Promise(() => {})),
}));

const root = document.documentElement;
const shown = () => (root.dataset.theme === undefined ? "dark" : root.dataset.theme);
const kept = () => [localStorage.getItem("bf_theme"), localStorage.getItem("bf_theme_served")];

/** The system's own choice, which a test may change while the page is open. */
const system = { light: false, heard: new Set<() => void>() };
const systemTurns = (light: boolean) => act(() => ((system.light = light), system.heard.forEach((f) => f())));

function Toggle() {
  const [theme, toggle] = useTheme();
  return <button onClick={toggle}>{theme}</button>;
}

let client: QueryClient;
function open() {
  client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <WordsGate>
        <p>the page</p>
      </WordsGate>
      <Toggle />
    </QueryClientProvider>,
  );
}
/** `whoami` answers, as the panel's first read of it does. */
const answers = (who: Record<string, unknown>) =>
  act(async () => {
    client.setQueryData(keys.whoami, { id: "ana", ...who });
    // The cache tells who reads it a moment after.
    await new Promise((told) => setTimeout(told, 5));
  });

beforeEach(() => {
  localStorage.clear();
  delete root.dataset.theme;
  root.lang = "en";
  server.asked.length = 0;
  system.light = false;
  system.heard.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === "(prefers-color-scheme: light)" && system.light;
    },
    addEventListener: (_: string, f: () => void) => system.heard.add(f),
    removeEventListener: (_: string, f: () => void) => system.heard.delete(f),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the theme the server says", () => {
  it("is shown as soon as it says it, before the words are read, and kept for the next load", async () => {
    open();
    expect(shown()).toBe("dark");
    await answers({ theme: "light" });
    expect(shown()).toBe("light");
    expect(screen.getByRole("button").textContent).toBe("light");
    // Apart from a choice made here, which nobody made.
    expect(kept()).toEqual([null, "light"]);
    expect(screen.queryByText("the page")).toBeNull();
    expect(server.asked, "nothing is asked for its sake").toEqual(["/api/v1/vocabulary"]);
  });

  it("follows the system, and its changes, where it is the system's", async () => {
    system.light = true;
    open();
    expect(shown()).toBe("dark");
    await answers({ theme: "system" });
    expect(shown()).toBe("light");
    expect(kept()).toEqual([null, "system"]);
    await systemTurns(false);
    expect(shown()).toBe("dark");
    // Another person's, who chose for themselves: the system is let go.
    await answers({ theme: "light" });
    await systemTurns(false);
    expect(shown()).toBe("light");
    expect(system.heard.size).toBe(0);
  });

  it.each([
    ["none", {}],
    ["one this panel does not know", { theme: "sepia" }],
    ["one that is no text", { theme: { name: "light" } }],
  ])("is the default again when it says %s, whatever the system is and whatever it said before", async (_, said) => {
    system.light = true;
    localStorage.setItem("bf_theme_served", "light");
    root.dataset.theme = "light";
    open();
    expect(shown(), "until it answers, what it said last time stands").toBe("light");
    await answers(said);
    expect(shown()).toBe("dark");
    expect(kept()).toEqual([null, null]);
  });
});

describe("a choice made here", () => {
  it("wins over what the server says, now and later", async () => {
    open();
    await answers({ theme: "light" });
    fireEvent.click(screen.getByRole("button", { name: "light" }));
    expect(shown()).toBe("dark");
    expect(kept()).toEqual(["dark", "light"]);
    await answers({ theme: "light", id: "bia" });
    expect(shown()).toBe("dark");
    cleanup();
    open();
    await answers({ theme: "light" });
    expect(shown()).toBe("dark");
  });

  it("wins over the system", async () => {
    open();
    await answers({ theme: "system" });
    fireEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(shown()).toBe("light");
    await systemTurns(false);
    expect(shown()).toBe("light");
  });

  it("lasts the visit in a browser that keeps nothing", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "dark" }));
    await answers({ theme: "dark" });
    expect(shown()).toBe("light");
    // The page holds that choice until it is left, or one is kept: so no later test starts with it.
    vi.restoreAllMocks();
    fireEvent.click(screen.getByRole("button", { name: "light" }));
  });

  it("is not made by opening the page", async () => {
    root.dataset.theme = "light";
    open();
    await answers({ theme: "dark" });
    expect(kept()).toEqual([null, "dark"]);
    expect(shown()).toBe("dark");
  });
});

describe("the page's language", () => {
  it.each([
    ["en-GB", "en-GB"],
    ["EN-us", "en-US"],
    // The texts are English whatever the person reads: the page says so, for whoever hears them.
    ["pt-BR", "en"],
    ["", "en"],
    [undefined, "en"],
    ["not a tag", "en"],
    [7, "en"],
  ])("where the server says %j is %s", (said, lang) => expect(pageLanguage(said)).toBe(lang));

  it("is on the page once the server says it, and goes with it", async () => {
    open();
    await answers({ language: "en-GB" });
    expect(root.lang).toBe("en-GB");
    await answers({ language: "pt-BR" });
    expect(root.lang).toBe("en");
  });
});
