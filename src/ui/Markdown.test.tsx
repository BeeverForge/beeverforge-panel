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

// BeeverForge/beeverforge-panel#71. A comment is read with the lines it was typed on.
describe("line breaks", () => {
  it("are joined as Markdown joins them, unless they are asked for", () => {
    const page = shown("first line\nsecond line");
    expect(page.querySelectorAll("p")).toHaveLength(1);
    expect(page.querySelectorAll("br")).toHaveLength(0);
  });

  it("are each kept when asked for, inside emphasis and links too", () => {
    const page = render(<Markdown breaks>{"first line\nsecond *line\nthird* [a\nlink](https://example.com)"}</Markdown>).container;
    expect(page.querySelectorAll("br")).toHaveLength(3);
    expect(page.querySelector("p")?.textContent).toBe("first line\nsecond line\nthird a\nlink");
  });

  it("leave code as it was written", () => {
    const page = render(<Markdown breaks>{"```\nline one\nline two\n```"}</Markdown>).container;
    expect(page.querySelectorAll("br")).toHaveLength(0);
    expect(page.querySelector("code")?.textContent).toBe("line one\nline two\n");
  });
});

describe("a collapsible section written as HTML", () => {
  const text = "Triage\n\n<details><summary>Raw error</summary>\n\nTraceback: boom\n\n</details>";
  it("shows no markup characters, and the raw error stays readable", () => {
    const page = shown(text);
    expect(page.textContent).not.toMatch(/<\/?(details|summary)>/);
    expect(page.textContent).toContain("Raw error");
    expect(page.textContent).toContain("Traceback: boom");
  });
  it("is handled when written on one line, too", () => {
    const page = shown("<details><summary>Raw error</summary>boom</details>");
    expect(page.textContent).not.toContain("<");
    expect(page.textContent).toContain("boom");
  });
  it("leaves other raw HTML shown as text", () => {
    expect(shown("<b>x</b>").textContent).toContain("<b>");
  });
  it("with line breaks kept shows no markup and the raw error stays readable", () => {
    const page = render(<Markdown breaks>{text}</Markdown>).container;
    expect(page.textContent).not.toMatch(/<\/?(details|summary)>/);
    expect(page.textContent).toContain("Raw error");
    expect(page.textContent).toContain("Traceback: boom");
  });
  it("inline in a paragraph keeps the summary apart from what follows", () => {
    const page = render(<Markdown breaks>{"a <details><summary>Raw error</summary>boom</details> b"}</Markdown>).container;
    expect(page.textContent).not.toContain("<");
    expect(page.textContent).toMatch(/Raw error\s+boom/);
    const plain = shown("- a <details><summary>Raw error</summary>boom</details>");
    expect(plain.textContent).not.toContain("<");
    expect(plain.textContent).toMatch(/Raw error\s+boom/);
  });
  it("leaves a multi-line HTML block that is not a details section as it was, line breaks kept or not", () => {
    const block = "<!-- marker -->\n<div>\nline one\nline two\n</div>";
    const plain = shown(block).innerHTML;
    const kept = render(<Markdown breaks>{block}</Markdown>).container;
    expect(kept.innerHTML).toBe(plain);
    expect(kept.querySelectorAll("br")).toHaveLength(0);
    expect(kept.textContent).toContain("line one\nline two");
  });
});

describe("Slack's *bold*", () => {
  const bolded = (text: string) => render(<Markdown starBold>{text}</Markdown>).container;

  it("is bold in prose", () => {
    const page = bolded("say *this* now");
    expect([...page.querySelectorAll("strong")].map((b) => b.textContent)).toEqual(["this"]);
  });

  it.each([
    ["a ``` fence", "```\n*raw*\n```"],
    ["a ~~~ fence", "~~~\n*raw*\n~~~"],
    ["an indented block", "text\n\n    *raw*\n"],
  ])("is left as written inside %s", (_name, text) => {
    const page = bolded(text);
    expect(page.querySelectorAll("strong")).toHaveLength(0);
    expect(page.querySelector("pre")?.textContent).toContain("*raw*");
  });

  it("is bold again after a fence closes", () => {
    const page = bolded("~~~\n*raw*\n~~~\n\n*real*");
    expect([...page.querySelectorAll("strong")].map((b) => b.textContent)).toEqual(["real"]);
  });
});
