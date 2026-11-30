// @vitest-environment jsdom
// What a card, a pull request or an agent says is read, never fetched
// (BeeverForge/beeverforge-panel#55).
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

afterEach(cleanup);

const shown = (text: string) => render(<Markdown>{text}</Markdown>).container;
const links = (page: HTMLElement) => [...page.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("target")]);
/** Whatever would make the browser request something just by drawing the text. */
const fetching = (page: HTMLElement) => page.querySelectorAll("img, picture, source, video, audio, iframe, object, embed, link, [src], [srcset]");

const CHART = "https://images.example.com/chart.png";

describe("an image in Markdown", () => {
  it.each([
    `![a chart](${CHART})`,
    "![a chart](http://images.example.com/chart.png)",
    "![a chart](/api/v1/projects)",
    "![a chart](screens/chart.png)",
    "![a chart](//images.example.com/chart.png)",
    "![a chart](data:image/png;base64,iVBORw0KGgo=)",
    `![a chart][shot]\n\n[shot]: ${CHART}`,
    `[![a badge](${CHART})](https://ci.example.com)`,
    `| shot |\n|---|\n| ![a chart](${CHART}) |`,
    `<img src="${CHART}" alt="raw">`,
  ])("is never drawn, so nothing is fetched: %s", (text) => {
    expect(fetching(shown(text))).toHaveLength(0);
  });

  it("at a web address is a link to it, named by its alt text, in a new tab", () => {
    expect(links(shown(`![a chart](${CHART})`))).toEqual([["Image: a chart", CHART, "_blank"]]);
  });

  it("with no alt text is named by its address", () => {
    expect(links(shown(`![](${CHART})`))).toEqual([[`Image: ${CHART}`, CHART, "_blank"]]);
  });

  it.each(["/api/v1/projects", "screens/chart.png", "//images.example.com/chart.png"])("at any other address is text that says where it points: %s", (address) => {
    const page = shown(`![a chart](${address})`);
    expect(links(page)).toEqual([]);
    expect(page.textContent).toBe(`Image: a chart (${address})`);
  });

  it("whose address is not kept is its alt text alone", () => {
    const page = shown("![a chart](data:image/png;base64,iVBORw0KGgo=)");
    expect(links(page)).toEqual([]);
    expect(page.textContent).toBe("Image: a chart");
  });

  it("inside a link is its name, in that link and no other", () => {
    expect(links(shown(`[![a badge](${CHART})](https://ci.example.com)`))).toEqual([["Image: a badge", "https://ci.example.com", "_blank"]]);
  });
});
