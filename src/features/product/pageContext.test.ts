// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#96 (E88; part of #16): the core's tests/test_the_panel_is_a_chat.py,
// "the message carries the page, card or pull request on screen". `pageContext` is the core's
// `pageContext` read from the panel's addresses: the room, the logs, the board with a card or a pull
// request open, a line's other pages, the floor; and a card or a project of another product is never
// named, since the server refuses a card of another project.
import { describe, expect, it } from "vitest";
import { addressNow, pageContext } from "./pageContext";

const at = (pathname: string, search: Record<string, unknown> = {}, project = "quayside") => pageContext({ pathname, search }, project);

describe("the context of a message", () => {
  it.each([
    ["the product room", "/p/quayside/product", {}, { page: "product", project: "quayside" }],
    ["the room on a card's link", "/p/quayside/product", { card: "42" }, { page: "product", project: "quayside" }],
    ["the product-only address", "/product/quayside", {}, { page: "product", project: "quayside" }],
    ["a line's logs", "/p/quayside/logs", {}, { page: "logs" }],
    ["a run's log", "/p/quayside/logs/7", {}, { page: "logs" }],
    ["every line's logs", "/logs", {}, { page: "logs" }],
    ["the board", "/p/quayside/board", {}, { page: "board", project: "quayside" }],
    ["a card open on the board", "/p/quayside/board", { card: "42" }, { page: "card", project: "quayside", card: "42" }],
    ["a card whose address came parsed as a number", "/p/quayside/board", { card: 42 }, { page: "card", project: "quayside", card: "42" }],
    ["a pull request open on the board", "/p/quayside/board", { pr: "9" }, { page: "pr", project: "quayside" }],
    ["a line's page", "/p/quayside", {}, { page: "project", project: "quayside" }],
    ["a line's costs", "/p/quayside/costs", {}, { page: "project", project: "quayside" }],
    ["the floor", "/", {}, { page: "index" }],
  ])("%s", (_what, pathname, search, said) => {
    expect(at(pathname, search)).toEqual(said);
  });

  it("names a line with its address decoded, as the chat's project is", () => {
    expect(at("/p/quay%20side/board", { card: "1" }, "quay side")).toEqual({ page: "card", project: "quay side", card: "1" });
  });

  it("never names a card or a project that is not the chat's", () => {
    expect(at("/p/harbour/board", { card: "42" })).toEqual({ page: "board" });
    expect(at("/p/harbour/board", { pr: "9" })).toEqual({ page: "board" });
    expect(at("/p/harbour", {})).toEqual({ page: "project" });
    expect(at("/p/harbour/costs", {})).toEqual({ page: "project" });
    expect(at("/board", { card: "42" })).toEqual({ page: "board" });
  });

  it("names a card only on the board: a query left on another page is not a card", () => {
    expect(at("/p/quayside/costs", { card: "42" })).toEqual({ page: "project", project: "quayside" });
  });

  it("is the board, not a card, when the card in the address is empty", () => {
    expect(at("/p/quayside/board", { card: "" })).toEqual({ page: "board", project: "quayside" });
  });
});

describe("the address a message is sent from", () => {
  it("is read as the router writes it: a card as a number or a string, the page's path", () => {
    window.history.replaceState({}, "", "/p/quayside/board?card=42&pr=%229%22&other=text");
    expect(addressNow()).toEqual({ pathname: "/p/quayside/board", search: { card: 42, pr: "9", other: "text" } });
    expect(pageContext(addressNow(), "quayside")).toEqual({ page: "card", project: "quayside", card: "42" });
  });

  it("has no query where there is none", () => {
    window.history.replaceState({}, "", "/p/quayside");
    expect(addressNow()).toEqual({ pathname: "/p/quayside", search: {} });
  });
});