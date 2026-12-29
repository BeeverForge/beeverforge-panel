// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#372, held for #14/#15. The core's tests/test_autonomy_is_read_from_the_record.py:
// "a store that will not answer is said as that, never read as an empty record". A record the server
// could not read (`readable: false`) says so in the server's own words and draws no figure: an empty
// record is a block of zeros, and an unreadable one must not look like it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WordsContext } from "../../api/words";
import { WORDS } from "../../testing/words";
import { CostsPage } from "./CostsPage";

const server = vi.hoisted(() => ({ autonomy: undefined as unknown }));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) =>
    path === "/api/v1/projects"
      ? [{ name: "acme" }]
      : path === "/api/v1/whoami"
        ? { id: "ana", scopes: ["floor"] }
        : path === "/api/v1/messages/acme"
          ? { project: "acme", messages: [], pending: [], suggestion: null }
          : { project: "acme", projects: ["acme"], runs: [], tasks: [], product: undefined, autonomy: server.autonomy },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: ReactNode; params: { project: string } }) => <a href={`/p/${params.project}/costs`}>{children}</a>,
  useParams: () => ({ project: "acme" }),
}));

const LABELS = { title: "Autonomia", yield: "integrados sem toque", rework: "passes de código por card", measured: "merges medidos", before: "antes do registro" };
const UNREADABLE = "O registro dos cards não pôde ser lido agora; isto não é um registro vazio.";

async function open() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <WordsContext.Provider value={WORDS}>
        <CostsPage />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByRole("group", { name: "Filters" });
  await waitFor(() => expect(client.getQueryData(["projects"])).toBeDefined());
}
const block = () => screen.getByRole("heading", { name: "Autonomia" }).closest("section")!;

afterEach(() => {
  cleanup();
  server.autonomy = undefined;
});

describe("a record the server could not read", () => {
  it("says so in the server's words, and draws no figure", async () => {
    server.autonomy = { readable: false, said: { labels: LABELS, headline: UNREADABLE } };
    await open();
    expect(block().textContent).toContain(UNREADABLE);
    expect(block().querySelector("dl")).toBeNull();
    for (const label of [LABELS.yield, LABELS.rework, LABELS.measured, LABELS.before]) expect(block().textContent).not.toContain(label);
  });

  it("is not what an empty record looks like: that one draws its figures, with the yield unknown rather than zero", async () => {
    server.autonomy = { readable: true, measured: 0, yield: null, rework_rate: null, before_the_record: [], repair_depth: {}, park_reasons: {}, said: { labels: LABELS, headline: "Nada medido ainda." } };
    await open();
    expect([...block().querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])).toEqual([
      [LABELS.yield, "—"],
      [LABELS.rework, "—"],
      [LABELS.measured, "0"],
      [LABELS.before, "0"],
    ]);
    expect(block().textContent).not.toContain(UNREADABLE);
  });
});
