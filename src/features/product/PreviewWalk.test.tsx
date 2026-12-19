// @vitest-environment jsdom
// #417: the product room's preview walk opens the address the board's walk opens: the first service,
// in the order the server gives, whose address may be followed. The room does not re-rank it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PreviewRead } from "../../api/types";
import { tryAddress } from "../board/tryAddress";
import { PreviewWalk } from "./PreviewWalk";

const fixture = vi.hoisted(() => ({ data: {} as PreviewRead }));
const left = vi.hoisted(() => [] as string[]);

vi.mock("../../api/queries", () => ({
  q: {
    preview: (project: string, unit: string) => ({
      queryKey: ["preview", project, unit],
      queryFn: async () => fixture.data,
    }),
  },
}));
vi.mock("./leave", () => ({ leave: (address: string) => left.push(address) }));

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  left.length = 0;
});

const walk = () => render(<QueryClientProvider client={client}><PreviewWalk project="p" card="7" /></QueryClientProvider>);

it("walks into the server's first service, though the change's own service is a later one", async () => {
  fixture.data = {
    live: true,
    state: "live",
    services: [
      { name: "db", url: "https://db.preview.example/?key=k", from_change: false },
      { name: "web", url: "https://web.preview.example/?key=k", from_change: true },
    ],
  };
  walk();
  await waitFor(() => expect(left).toEqual(["https://db.preview.example/?key=k"]));
  expect(left).toEqual([tryAddress(fixture.data)]);
});

it("passes over a first service whose address may not be followed, to the next in the server's order", async () => {
  fixture.data = {
    live: true,
    state: "live",
    services: [
      { name: "bad", url: "javascript:alert(1)", from_change: false },
      { name: "db", url: "https://db.preview.example/", from_change: false },
      { name: "web", url: "https://web.preview.example/", from_change: true },
    ],
  };
  walk();
  await waitFor(() => expect(left).toEqual(["https://db.preview.example/"]));
});
