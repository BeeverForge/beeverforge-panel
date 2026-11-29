// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#7: the panel keeps no copy of the server's words, so a page that
// could not read them says why instead of drawing a factory without them.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refusal } from "../api/http";
import { useWords } from "../api/words";
import { READ } from "../testing/words";
import { WordsGate } from "./WordsGate";

const server = vi.hoisted(() => ({ asked: [] as string[], answers: [] as (() => unknown)[] }));

vi.mock("../api/http", async (original) => ({
  ...(await original<typeof import("../api/http")>()),
  get: async (path: string) => {
    server.asked.push(path);
    return (server.answers.length > 1 ? server.answers.shift()! : server.answers[0]!)();
  },
}));

const refused = (status: number) => () => {
  throw new Refusal(status, { detail: "Not Found" });
};

function Page() {
  return <p>the floor of {useWords().brand}</p>;
}

let client: QueryClient;
const open = () =>
  render(
    <QueryClientProvider client={client}>
      <WordsGate>
        <Page />
      </WordsGate>
    </QueryClientProvider>,
  );

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.asked.length = 0;
  server.answers = [() => READ];
  document.title = "Factory floor";
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe("opening the panel", () => {
  it("draws the page once the words are read, under the deployment's own name", async () => {
    open();
    expect(screen.queryByText(/the floor of/)).toBeNull();
    expect(await screen.findByText("the floor of Acme Factory")).toBeTruthy();
    expect(server.asked).toEqual(["/api/v1/vocabulary"]);
    expect(document.title).toBe("Acme Factory");
  });

  it("says a server without the words is older than the panel, and draws none of the page", async () => {
    server.answers = [refused(404)];
    open();
    expect(await screen.findByRole("heading", { name: "This server is older than the panel" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Upgrade the server");
    expect(screen.queryByText(/the floor of/)).toBeNull();
    expect(document.title).toBe("Factory floor");
  });

  it("asks for a sign-in, and reads again when asked to", async () => {
    server.answers = [refused(401), () => READ];
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("the floor of Acme Factory")).toBeTruthy();
  });

  it("asks an API that is not up again by itself, and goes on saying why meanwhile", async () => {
    vi.useFakeTimers();
    try {
      server.answers = [refused(503), () => new Promise(() => {})];
      open();
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(server.asked).toHaveLength(1);
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(server.asked).toHaveLength(2);
      expect(screen.getByRole("heading").textContent).toBe("The panel could not read the server's words");
      expect(screen.getByRole("button", { name: "Try again" }).getAttribute("aria-busy")).toBe("true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not ask again by itself once the server has refused", async () => {
    vi.useFakeTimers();
    try {
      server.answers = [refused(404)];
      open();
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      expect(server.asked).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names what a vocabulary is missing", async () => {
    server.answers = [() => ({ ...READ, stations: [] })];
    open();
    expect((await screen.findByRole("alert")).textContent).toContain("the API's vocabulary is missing stations");
  });
});
