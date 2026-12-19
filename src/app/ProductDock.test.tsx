// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#96 (E87; part of #16): the product role can be reached from a
// project's other pages. Where the dock is offered, that its button is named and reads nothing
// while closed, and that opening it mounts the room's own conversation, in the dock's frame, for
// the page's project, as the room or as one's own. It follows the project when that changes, and
// stays closed once the dock is no longer offered.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dockReadsProducts, productDockOffered } from "./lines";
import { MoreMenu } from "./MoreMenu";
import { ProductDock } from "./ProductDock";
import { useDockOpen } from "./useDockOpen";

const server = vi.hoisted(() => ({ asked: [] as string[] }));
vi.mock("../api/http", async (original) => ({
  ...(await original<typeof import("../api/http")>()),
  post: async (path: string) => {
    server.asked.push(path);
    return { ok: true, data: { agent: "Tide" } };
  },
}));
// The room's own conversation, which has its own tests: here it is what the dock mounts, and what it
// was handed.
vi.mock("../features/product/ProductPage", () => ({
  Conversation: (p: { project: string; room: boolean; session: string; dock?: boolean; title: string; agent: string; tools: React.ReactNode }) => (
    <div data-testid="conversation" data-project={p.project} data-room={String(p.room)} data-dock={String(Boolean(p.dock))} data-session={p.session}>
      <h2>{p.title}</h2>
      <span>{p.agent}</span>
      {p.tools}
    </div>
  ),
}));

function Holder() {
  const [on, setOn] = useState(false);
  return (
    <>
      <ProductDock project="quayside" open={on} onOpen={() => setOn(true)} onClose={() => setOn(false)} />
      <MoreMenu themeLabel="Theme" onTheme={() => {}} logout={undefined} floor={false} onProduct={() => setOn(true)} />
    </>
  );
}
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Holder />
    </QueryClientProvider>,
  );
const button = (name: RegExp) => screen.findByRole("button", { name });

beforeEach(() => {
  localStorage.clear();
  server.asked.length = 0;
});
afterEach(cleanup);
describe("where the dock is offered", () => {
  const base = { line: "quayside", known: true, noProduct: false, path: "/p/quayside/board", products: ["quayside"] as string[] | undefined };
  it("on a project's pages, for a credential with the product area", () => {
    for (const path of ["/p/quayside", "/p/quayside/board", "/p/quayside/logs", "/p/quayside/costs"]) expect(productDockOffered({ ...base, path })).toBe(true);
  });
  it("not on the floor, and not before the credential is known", () => {
    expect(productDockOffered({ ...base, line: undefined, path: "/" })).toBe(false);
    expect(productDockOffered({ ...base, known: false })).toBe(false);
  });
  it("not in the product room's own pages, nor for a credential without the product area", () => {
    for (const path of ["/p/quayside/product", "/p/quayside/product/requirements", "/product/quayside"]) expect(productDockOffered({ ...base, path })).toBe(false);
    expect(productDockOffered({ ...base, noProduct: true })).toBe(false);
  });
  it("not for a project the product list does not hold, and still while that list is unread", () => {
    expect(productDockOffered({ ...base, products: ["harbour"] })).toBe(false);
    expect(productDockOffered({ ...base, products: undefined })).toBe(true);
  });
});

describe("what the shell reads for the dock", () => {
  const base = { line: "quayside", known: true, noProduct: false, path: "/p/quayside/board" };
  it("reads the product list on a project's pages, and nothing of it in the product room (#269)", () => {
    expect(dockReadsProducts(base)).toBe(true);
    for (const path of ["/p/quayside/product", "/p/quayside/product/requirements", "/product/quayside"]) expect(dockReadsProducts({ ...base, path })).toBe(false);
  });
  it("reads nothing before the credential is known, on the floor, or for a credential without the product area", () => {
    expect(dockReadsProducts({ ...base, known: false })).toBe(false);
    expect(dockReadsProducts({ ...base, line: undefined, path: "/" })).toBe(false);
    expect(dockReadsProducts({ ...base, noProduct: true })).toBe(false);
  });
});

describe("the dock's button", () => {
  it("is named, and reads nothing while it is closed", async () => {
    open();
    expect(await button(/^Ask the product$/)).toBeTruthy();
    expect(server.asked).toEqual([]);
  });

  it("is also an entry of the More menu, which opens the same drawer", async () => {
    open();
    fireEvent.click(await button(/^More$/));
    fireEvent.click(await screen.findByRole("button", { name: "Ask the product", hidden: false }));
    expect(await screen.findByRole("dialog", { name: "quayside's product" })).toBeTruthy();
  });
});
describe("opening it", () => {
  it("mounts the room's conversation for this project, as the dock, the project room first", async () => {
    open();
    fireEvent.click(await button(/^Ask the product/));
    const drawer = await screen.findByRole("dialog", { name: "quayside's product" });
    const chat = await within(drawer).findByTestId("conversation");
    expect(chat.dataset).toMatchObject({ project: "quayside", room: "true", dock: "true" });
    expect(within(chat).getByText("Project room")).toBeTruthy();
    await waitFor(() => expect(within(chat).getByText("Tide")).toBeTruthy());
  });

  it("is the person's own conversation when they choose Yours, begun once and kept as the room keeps it", async () => {
    open();
    fireEvent.click(await button(/^Ask the product/));
    fireEvent.click(await screen.findByRole("button", { name: "Yours" }));
    const chat = await screen.findByTestId("conversation");
    expect(chat.dataset.room).toBe("false");
    const session = chat.dataset.session!;
    expect(session).not.toBe("");
    expect(localStorage.getItem("bf.prod.session.quayside")).toBe(session);
    fireEvent.click(screen.getByRole("button", { name: "Room" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yours" }));
    expect((await screen.findByTestId("conversation")).dataset.session).toBe(session);
  });

  it("opens on the conversation the room last had, and closes with Escape", async () => {
    localStorage.setItem("bf.prod.room", "0");
    localStorage.setItem("bf.prod.session.quayside", "s-kept");
    open();
    fireEvent.click(await button(/^Ask the product/));
    expect((await screen.findByTestId("conversation")).dataset).toMatchObject({ room: "false", session: "s-kept" });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("follows the page's project while open, with that project's own conversation, not the last one's", async () => {
    localStorage.setItem("bf.prod.session.harbour", "s-harbour");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = (project: string) => (
      <QueryClientProvider client={client}>
        <ProductDock project={project} open onOpen={() => {}} onClose={() => {}} />
      </QueryClientProvider>
    );
    const { rerender } = render(view("quayside"));
    fireEvent.click(await screen.findByRole("button", { name: "Yours" }));
    const mine = (await screen.findByTestId("conversation")).dataset.session!;
    expect(mine).not.toBe("");
    rerender(view("harbour"));
    // Harbour's own conversation is the one it kept; quayside's private session is not carried over.
    await waitFor(() => expect(screen.getByTestId("conversation").dataset.project).toBe("harbour"));
    const chat = screen.getByTestId("conversation");
    expect(chat.dataset.room).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Yours" }));
    expect((await screen.findByTestId("conversation")).dataset.session).toBe("s-harbour");
    expect(localStorage.getItem("bf.prod.session.quayside")).toBe(mine);
  });
});

describe("whether the drawer is open", () => {
  it("is closed when the dock stops being offered, and stays closed when it is offered again", () => {
    const { result, rerender } = renderHook(({ offered }) => useDockOpen(offered), { initialProps: { offered: true } });
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    rerender({ offered: false });
    expect(result.current[0]).toBe(false);
    rerender({ offered: true });
    expect(result.current[0]).toBe(false);
  });
});
