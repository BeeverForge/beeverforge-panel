// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#94 (opening and thumbnails): the files a message carried are shown
// and opened with the credential in a header, never in the address, and a discarded one reads as
// discarded. The core's `tests/test_the_product_owner_s_page.py` holds the same for `panel.html`.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearToken, setToken } from "../../api/http";
import { useToasts } from "../../ui/toast";
import { discardedKey, useDiscarded } from "./discarded";
import { SentFiles } from "./SentFiles";

const ID = "a".repeat(64);
const at = { project: "books", room: false, session: "s1" };
const asked: { url: string; headers: Record<string, string> }[] = [];

beforeEach(() => {
  asked.length = 0;
  setToken("secret-token");
  useToasts.setState({ toasts: [] });
  useDiscarded.setState({ keys: new Set() });
  URL.createObjectURL = vi.fn(() => "blob:made");
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      asked.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
      return new Response(new Blob(["x"], { type: "image/png" }), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  clearToken();
  vi.unstubAllGlobals();
});

describe("a file a message carried", () => {
  it("shows an image as a thumbnail, asked with the credential in a header and none in the address", async () => {
    const { container } = render(<SentFiles at={at} files={[{ id: ID, name: "tela.png", size: 2048 }]} />);
    await waitFor(() => expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:made"));
    expect(asked).toHaveLength(1);
    expect(asked[0]!.url).toBe(`/api/product/books/attachments/${ID}?room=0&session=s1`);
    expect(asked[0]!.url).not.toContain("secret-token");
    expect(asked[0]!.headers).toMatchObject({ authorization: "Bearer secret-token" });
  });

  it("asks nothing for a file that is not an image until it is opened, then saves it under its name", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<SentFiles at={at} files={[{ id: ID, name: "ata.pdf", size: 10 }]} />);
    expect(asked).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /ata\.pdf/ }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(asked[0]!.url).not.toContain("secret-token");
    expect(asked[0]!.headers).toMatchObject({ authorization: "Bearer secret-token" });
    click.mockRestore();
  });

  it("says when a file could not be opened", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 404 })));
    render(<SentFiles at={at} files={[{ id: ID, name: "ata.pdf" }]} />);
    fireEvent.click(screen.getByRole("button", { name: /ata\.pdf/ }));
    await waitFor(() => expect(useToasts.getState().toasts.map((t) => [t.title, t.body])).toContainEqual(["ata.pdf could not be opened", "the API answered 404"]));
  });

  it("says the server's own sentence when it sent one for a file it would not give", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "that file was discarded" }), { status: 410 })));
    render(<SentFiles at={at} files={[{ id: ID, name: "ata.pdf" }]} />);
    fireEvent.click(screen.getByRole("button", { name: /ata\.pdf/ }));
    await waitFor(() => expect(useToasts.getState().toasts.map((t) => t.body)).toContain("that file was discarded"));
  });

  it("shows a file of an image type as a thumbnail whatever its name", async () => {
    const { container } = render(<SentFiles at={at} files={[{ id: ID, name: "scan", type: "image/jpeg" }]} />);
    await waitFor(() => expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:made"));
  });

  it("reads a discarded file as discarded, with nothing to open and nothing asked", () => {
    render(<SentFiles at={at} files={[{ id: ID, name: "tela.png", url: "blob:local", gone: true }]} />);
    expect(screen.getByText("discarded")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    expect(asked).toEqual([]);
  });

  it("reads a file discarded while the page was open as discarded, at once", () => {
    const { container } = render(<SentFiles at={at} files={[{ id: ID, name: "ata.pdf" }]} />);
    expect(screen.getByRole("button", { name: /ata\.pdf/ })).toBeTruthy();
    act(() => useDiscarded.getState().add(discardedKey(at, ID)));
    expect(screen.getByText("discarded")).toBeTruthy();
    expect(container.querySelector("button")).toBeNull();
  });

  it("draws a file's name as text, never as markup", () => {
    const name = "<img src=x onerror=alert(1)>.pdf";
    render(<SentFiles at={at} files={[{ id: ID, name }]} />);
    expect(document.querySelector("img[src='x']")).toBeNull();
    expect(screen.getByText(name)).toBeTruthy();
  });

  it("shows the picture a message was sent with at once, asking for nothing", () => {
    const { container } = render(<SentFiles at={at} files={[{ id: ID, name: "tela.png", url: "blob:local" }]} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:local");
    expect(asked).toEqual([]);
  });
});
