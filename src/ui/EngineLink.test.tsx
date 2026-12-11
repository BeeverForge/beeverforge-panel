// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#228. Every way into the engine's UI (a run's, a line's) opens only
// at a web address or a path on this deployment; any other address is said, like a missing one.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGINE_LINK_UNREADABLE, EngineLink } from "./EngineLink";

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
