// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { pageTitle, useLandingFocus, usePageTitle } from "./arrival";

afterEach(cleanup);

describe("the browser's title", () => {
  it.each([
    ["/", "Acme"],
    ["/logs", "All runs · Acme"],
    ["/product", "Product · Acme"],
    ["/p/borea", "borea · Acme"],
    ["/p/borea/board", "Board · borea · Acme"],
    ["/p/borea/card/7", "borea · Acme"],
    ["/p/borea/logs", "Logs · borea · Acme"],
    ["/p/borea/logs/7", "Log of #7 · borea · Acme"],
    ["/p/borea/costs", "Costs · borea · Acme"],
    ["/p/borea/costs/tasks", "Tasks that went badly · borea · Acme"],
    ["/p/borea/costs/tasks/12", "Task #12 · borea · Acme"],
    ["/p/borea/product", "Product · borea · Acme"],
    ["/p/borea/product/requirements", "Requirements · borea · Acme"],
    ["/p/two%20words/board/", "Board · two words · Acme"],
    ["/p/100%/board", "Board · 100% · Acme"],
    ["/nowhere", "Page not found · Acme"],
    ["/p/borea/nowhere", "Page not found · borea · Acme"],
  ])("of %s is %s", (path, title) => expect(pageTitle(path, "Acme")).toBe(title));

  it("follows the page", () => {
    const Page = ({ path }: { path: string }) => (usePageTitle(path, "Acme"), null);
    const { rerender } = render(<Page path="/" />);
    expect(document.title).toBe("Acme");
    rerender(<Page path="/p/borea/board" />);
    expect(document.title).toBe("Board · borea · Acme");
  });
});

describe("focus, when a page opens", () => {
  function Panel({ shown, loaded = true }: { shown: string; loaded?: boolean }) {
    useLandingFocus(shown);
    return (
      <>
        <button type="button">Find</button>
        <main key={shown}>
          {loaded && <h1>{shown}</h1>}
          <a href="#next">open from {shown}</a>
        </main>
      </>
    );
  }
  const heading = (name: string) => screen.getByRole("heading", { name });

  it("is left alone on the first page", () => {
    render(<Panel shown="floor" />);
    expect(document.activeElement).toBe(document.body);
  });

  it("goes to the new page's heading when the link followed left with its page", () => {
    const { rerender } = render(<Panel shown="floor" />);
    screen.getByRole("link").focus();
    rerender(<Panel shown="line" />);
    expect(document.activeElement).toBe(heading("line"));
  });

  it("waits for a heading that is drawn later", async () => {
    const { rerender } = render(<Panel shown="floor" />);
    screen.getByRole("link").focus();
    rerender(<Panel shown="line" loaded={false} />);
    expect(document.activeElement).toBe(document.body);
    await act(async () => rerender(<Panel shown="line" />));
    expect(document.activeElement).toBe(heading("line"));
  });

  it("stays on a control that is still there", () => {
    const { rerender } = render(<Panel shown="floor" />);
    screen.getByRole("button", { name: "Find" }).focus();
    rerender(<Panel shown="line" />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Find" }));
  });
});