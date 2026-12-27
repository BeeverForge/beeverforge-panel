// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#62. A gateway answering 502, 503 or 504 has no answer of its own to
// give, and a read it failed is asked again by itself; the server's own refusals are not, and
// nothing that writes ever is. These run the panel's own request, retry and shell rules over a
// `fetch` that answers in the order a test gives, never over a stand-in for the client.
import { QueryClientProvider, useMutation, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { post } from "../api/http";
import { q } from "../api/queries";
import { AskingAgain } from "./AskingAgain";
import { queryClient } from "./queryClient";

const sent: string[] = [];
const answer = (status: number, body: unknown) => () => new Response(JSON.stringify(body), { status });
const refusal = (status: number, detail?: string) => answer(status, detail ? { detail } : {});
const inbox = answer(200, [{}, {}]);

/** The answers in the order the requests arrive; the last one answers every later request. */
function serve(...answers: (() => Response)[]) {
  vi.stubGlobal("fetch", async (path: string) => {
    sent.push(path);
    return (answers[sent.length - 1] ?? answers.at(-1)!)();
  });
}

function Inbox() {
  const read = useQuery(q.inbox());
  if (read.isError) return <p role="alert">The inbox could not be read: {read.error.message}</p>;
  if (read.isPending) return <p>Reading the inbox</p>;
  return <p>{read.data.length} waiting</p>;
}

function Shell() {
  return (
    <QueryClientProvider client={queryClient}>
      <AskingAgain />
      <Inbox />
    </QueryClientProvider>
  );
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  sent.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a read a gateway failed", () => {
  it.each([502, 503, 504])("is asked again after a %i, and the page has its content without a click", async (status) => {
    serve(refusal(status), inbox);
    render(<Shell />);
    await pass(100);
    expect(sent).toHaveLength(1);
    expect(screen.queryByText("2 waiting")).toBeNull();
    await pass(1_000);
    expect(sent).toHaveLength(2);
    expect(screen.getByText("2 waiting")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says why it has nothing while it is asked again, with the sentence the gateway gave, and never says it is empty", async () => {
    serve(refusal(504, "the BeeverForge core did not answer in time: check its logs"), refusal(504), inbox);
    render(<Shell />);
    await pass(100);
    const said = screen.getByRole("status").textContent;
    expect(said).toContain("The API answered 504");
    expect(said).toContain("the BeeverForge core did not answer in time: check its logs");
    expect(said).toContain("asking again");
    expect(screen.getByText("Reading the inbox")).toBeTruthy();
    expect(screen.queryByText(/waiting|nothing/i)).toBeNull();
    // A gateway with nothing to say is the status alone.
    await pass(900);
    expect(screen.getByRole("status").textContent).toBe("The API answered 504 — asking again.");
  });

  it("is asked again with a back-off, as many times as a restarting core needs and no more", async () => {
    serve(refusal(503));
    render(<Shell />);
    await pass(100);
    expect(sent).toHaveLength(1);
    // 0.8, 1.6, 3.2, 6.4, 8 and 8 s after each failure: six more asks, 28 s in all.
    await pass(700);
    expect(sent).toHaveLength(2);
    await pass(1_600);
    expect(sent).toHaveLength(3);
    await pass(26_000);
    expect(sent).toHaveLength(7);
    // Given up: the page says it could not read, quoting the server, and the notice goes with it.
    expect(screen.getByRole("alert").textContent).toContain("the API answered 503");
    expect(screen.queryByRole("status")).toBeNull();
    await pass(120_000);
    expect(sent).toHaveLength(7);
  });
});

describe("a refusal the server means", () => {
  it.each([400, 401, 403, 404, 409, 500])("is not asked again after a %i", async (status) => {
    serve(refusal(status, "not for you"), inbox);
    render(<Shell />);
    await pass(60_000);
    expect(sent).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toContain("not for you");
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("a write a gateway failed", () => {
  it("is not sent again by itself", async () => {
    serve(refusal(504), answer(200, { ok: true }));
    function Save() {
      const save = useMutation({ mutationFn: () => post("/api/act/product_requirements", { project: "atlas" }, { project: "atlas" }) });
      return (
        <>
          <button onClick={() => save.mutate()}>Save</button>
          {save.isError && <p role="alert">{save.error.message}</p>}
        </>
      );
    }
    render(
      <QueryClientProvider client={queryClient}>
        <Save />
      </QueryClientProvider>,
    );
    await act(async () => screen.getByText("Save").click());
    await pass(120_000);
    expect(sent).toEqual(["/api/act/product_requirements"]);
    expect(screen.getByRole("alert").textContent).toContain("the API answered 504");
  });
});
