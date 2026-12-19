// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#267. The core's tests/test_the_product_owner_s_page.py:
// test_the_role_s_sign_off_is_not_repeated_under_its_own_name and
// test_a_message_of_files_alone_shows_the_files_not_their_placeholder. A reply's trailing sign-off
// that names the role is not drawn under the role's name, and a message whose words are only its
// files' placeholder shows the files without it. The page is the real one; its conversation is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isFilesPlaceholder, withoutSignOff } from "./bubbleText";
import { ProductPage } from "./ProductPage";

const chat = vi.hoisted(() => ({ turns: [] as Record<string, unknown>[] }));
vi.mock("../../api/http", async (original) => ({ ...(await original<typeof import("../../api/http")>()), get: async () => ({}) }));
vi.mock("../../api/actions", () => ({
  act: async (name: string) => ({ ok: true, message: "", data: name === "product_sessions" ? { agent: "Clara", sessions: [] } : {} }),
}));
vi.mock("../../live/productSocket", () => ({
  newSession: () => "new",
  useProductConversation: () => ({ turns: chat.turns, presence: { state: "idle" }, ready: true, earlier: "", refusal: "", staged: null, setStaged: () => {}, say: () => true, loadEarlier: () => {}, note: () => {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  Navigate: () => null,
  useParams: () => ({ project: "books" }),
}));
afterEach(cleanup);
Element.prototype.scrollTo = () => {};

const show = (turn: Record<string, unknown>) => {
  chat.turns = [{ id: "m1", who: "person", speaker: "ana", text: "x", ts: "2026-12-04T10:00:00Z", mine: false, ...turn }];
  localStorage.setItem("bf.prod.room", "0");
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ProductPage />
    </QueryClientProvider>,
  );
};
const bubble = (who: string) => document.querySelector(`[data-who="${who}"]`)!;

describe("the role's sign-off", () => {
  it("is not repeated under the role's own name", async () => {
    show({ who: "agent", speaker: "Clara", text: "Tudo certo.\n\n— Clara" });
    // The role's name is read from the server, so the bubble is checked once it has it.
    await screen.findByText("Clara");
    expect(bubble("agent").textContent).not.toContain("— Clara");
  });

  it("is kept when it names somebody else: only the role's own name is the bubble's repeat", async () => {
    show({ who: "agent", speaker: "Clara", text: "Tudo certo.\n\n— Rui" });
    // Once the role's name is known, so a strip that took any name would already have run.
    await screen.findByText("Clara");
    expect(bubble("agent").textContent).toContain("— Rui");
  });

  it("takes the dash of any of the three the core takes, and only at the very end", () => {
    for (const dash of ["—", "–", "-"]) expect(withoutSignOff(`ok\n${dash} Clara`, "Clara")).toBe("ok");
    expect(withoutSignOff("ok\n— Clara\nmore", "Clara")).toBe("ok\n— Clara\nmore");
    expect(withoutSignOff("— Clara", "Clara")).toBe("— Clara");
  });
});

describe("a message of files alone", () => {
  const file = { id: "f1", name: "tela.png", size: 10 };

  it("shows the files and not their placeholder", async () => {
    show({ mine: true, text: "[tela.png]", attachments: [file] });
    const list = await screen.findByRole("list", { name: "Files" });
    expect(list.textContent).toContain("tela.png");
    expect(bubble("me").textContent).not.toContain("[tela.png]");
  });

  it("shows the words when a person wrote some beside the files", async () => {
    show({ mine: true, text: "this one, please", attachments: [file] });
    await screen.findByRole("list", { name: "Files" });
    expect(screen.getByText("this one, please")).toBeTruthy();
  });

  it("shows words that merely look like the placeholder of other files", () => {
    expect(isFilesPlaceholder("[a.png] [b.png]", [{ name: "a.png" }, { name: "b.png" }])).toBe(true);
    expect(isFilesPlaceholder("[a.png]", [{ name: "a.png" }, { name: "b.png" }])).toBe(false);
    expect(isFilesPlaceholder("[a.png]", [])).toBe(false);
  });
});
