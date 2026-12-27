// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#90. On a board whose references are not numbers, the card is read
// by the reference as the board gave it, and its preview is asked for by a unit the core accepts.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/mayDoAll";
import { WORDS } from "../../testing/words";
import { CardDrawer } from "./CardDrawer";
import { previewUnit } from "./previewUnit";

const asked = vi.hoisted(() => [] as string[]);

vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    asked.push(path);
    const url = new URL(path, "http://panel.invalid");
    if (url.pathname === "/api/v1/board/acme") {
      return { board: true, card: { ref: url.searchParams.get("card"), readable: true, title: "A card", body: "", state: "open", open: true, comments: [], words: {} } };
    }
    if (url.pathname === "/api/v1/temporal/jobs") return { connected: true, jobs: [] };
    if (url.pathname.startsWith("/api/v1/preview/")) return { unit: "x", live: false, can_start: false };
    return [];
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => async () => {},
  useParams: () => ({ project: "acme" }),
  useSearch: () => ({}),
}));

const drawer = (cardRef: string) => (
  <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
    <WordsContext.Provider value={WORDS}>
      <CardDrawer project="acme" cardRef={cardRef} preview={false} onClose={() => {}} />
    </WordsContext.Provider>
  </QueryClientProvider>
);

beforeEach(() => {
  asked.length = 0;
});
afterEach(cleanup);

describe("a card on a board whose references are not numbers", () => {
  it("is read by its key, with no `#` put in front", async () => {
    render(drawer("PROJ-12"));
    await screen.findByText("Preview");
    expect(asked).toContain("/api/v1/board/acme?card=PROJ-12");
  });

  it("has its preview read by the number the core accepts", async () => {
    render(drawer("PROJ-12"));
    await screen.findByText("Preview");
    expect(asked).toContain("/api/v1/preview/acme/12");
  });

  it("has a repo-qualified card's preview read by its number", async () => {
    render(drawer("owner/repo#3"));
    await screen.findByText("Preview");
    expect(asked).toContain("/api/v1/preview/acme/3");
  });
});

describe("previewUnit", () => {
  it("takes the trailing number, and leaves a plain number or a requirement alone", () => {
    expect(previewUnit("PROJ-12")).toBe("12");
    expect(previewUnit("owner/repo#3")).toBe("3");
    expect(previewUnit("7")).toBe("7");
    expect(previewUnit("req0042")).toBe("req0042");
  });
});
