// @vitest-environment jsdom
// Whether a credential may only read a board: until `whoami` answers, and when it could not be
// read, it is read only on no guess (#302); once it answers, the scopes decide.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useReadOnly } from "./useReadOnly";

const server = vi.hoisted(() => ({ answer: "full" as "full" | "product" | "fails" | "never" }));
vi.mock("./http", async (original) => ({
  ...(await original<typeof import("./http")>()),
  get: async () => {
    if (server.answer === "fails") throw new Error("the registry is locked");
    if (server.answer === "never") return new Promise(() => undefined);
    return { id: "t", scopes: server.answer === "product" ? ["product"] : ["floor", "product"] };
  },
}));

function read(answer: typeof server.answer) {
  server.answer = answer;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(() => useReadOnly(), { wrapper }) };
}

describe("useReadOnly", () => {
  it("is read only while whoami is being asked", () => {
    expect(read("never").result.current).toBe(true);
  });

  it("is read only when whoami could not be read, not a guess that it may write", async () => {
    const { client, result } = read("fails");
    await waitFor(() => expect(client.getQueryState(["whoami"])?.status).toBe("error"));
    expect(result.current).toBe(true);
  });

  it("may write for a credential that answered with the floor", async () => {
    const { result } = read("full");
    await waitFor(() => expect(result.current).toBe(false));
  });

  it("is read only for a credential that answered product-only", async () => {
    const { client, result } = read("product");
    await waitFor(() => expect(client.getQueryState(["whoami"])?.status).toBe("success"));
    expect(result.current).toBe(true);
  });
});
