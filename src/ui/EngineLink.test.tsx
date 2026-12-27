// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#228. Every way into the engine's UI (a run's, a line's) opens only
// at a web address or a path on this deployment; any other address is said, like a missing one.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGINE_LINK_UNREAD, ENGINE_LINK_UNREADABLE, EngineLink } from "./EngineLink";

afterEach(cleanup);

describe("a way into the engine", () => {
  it.each([
    ["https://temporal.example/namespaces/default/workflows/w-7", "https://temporal.example/namespaces/default/workflows/w-7"],
    ["/temporal/namespaces/default/workflows/w-7", `${window.location.origin}/temporal/namespaces/default/workflows/w-7`],
  ])("opens %s in a new tab", (href, followed) => {
    render(<EngineLink href={href} what="run #7" />);
    const link = screen.getByRole("link", { name: /Engine/ });
    expect(link.getAttribute("href")).toBe(followed);
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "vbscript:msgbox(1)", "//evil.example/w-7", "temporal/w-7"])("at %s is no link, and says why", (href) => {
    const { container } = render(<EngineLink href={href} hint="The engine UI is at port 8233." what="run #7" />);
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByTitle(ENGINE_LINK_UNREADABLE).getAttribute("aria-disabled")).toBe("true");
  });

  it("at an address refused, with no room for words, is named by why", () => {
    render(<EngineLink href="javascript:alert(1)" what="run #7" iconOnly />);
    expect(screen.getByRole("img", { name: `Engine link unavailable: ${ENGINE_LINK_UNREADABLE}` })).toBeTruthy();
  });

  it("with no address says the server's sentence", () => {
    render(<EngineLink href={null} hint="The engine UI is at port 8233." what="run #7" />);
    expect(screen.getByTitle("The engine UI is at port 8233.")).toBeTruthy();
  });
});

// BeeverForge/beeverforge-panel#255. A row of words draws the one renderer with the sentence in view,
// so whoever cannot hover reads it too; what it follows, and what it refuses, is still the one rule.
describe("a way into the engine drawn in a row of words", () => {
  it("opens a web address as a link", () => {
    render(<EngineLink href="https://temporal.example/workflows" hint="The engine UI is at port 8233." label="open" said />);
    expect(screen.getByRole("link", { name: "open" }).getAttribute("href")).toBe("https://temporal.example/workflows");
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "//evil.example/w-7"])("says an address that is not a web one in view, and never links %s", (href) => {
    const { container } = render(<EngineLink href={href} hint="The engine UI is at port 8233." said />);
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText(ENGINE_LINK_UNREADABLE)).toBeTruthy();
    expect(container.textContent).not.toContain("port 8233");
  });

  it("says the server's sentence in view where nobody gave an address, its `commands` as code", () => {
    const { container } = render(<EngineLink href="" hint="Run `beeverforge up` and the engine UI is at port 8233." said />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("Run beeverforge up and the engine UI is at port 8233.");
    expect(screen.getByText("beeverforge up").tagName).toBe("CODE");
  });
});

// BeeverForge/beeverforge-panel#467. "Nobody said where" is a thing an answer says: while none has come,
// and when none could be read, the link does not say it.
describe("a way into the engine whose address is not known yet", () => {
  it("keeps its label and says nothing of being unavailable while the read is in flight", () => {
    const { container } = render(<EngineLink read="pending" what="acme's workflows" />);
    expect(container.textContent!.trim()).toBe("Engine");
    expect(container.querySelector("[aria-busy=true]")).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/unavailable|Nobody said/);
  });

  it("says the read failed, not that nobody said where", () => {
    const { container } = render(<EngineLink read="failed" />);
    expect(container.textContent).toContain(ENGINE_LINK_UNREAD);
    expect(container.innerHTML).not.toContain("Nobody said");
  });

  it("says nobody said where once an answer carried no address", () => {
    const { container } = render(<EngineLink read="read" />);
    expect(container.textContent).toContain("unavailable: Nobody said where this deployment's engine UI is.");
  });
});
