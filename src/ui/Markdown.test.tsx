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
    expect(links(shown(`[![a badge](${CHART})](https://ci.example.com)`))).toEqual([["Image: a badge", "https://ci.example.com/", "_blank"]]);
  });

  it("inside a link that is not followed is a link of its own, at a web address", () => {
    const page = shown(`[![a badge](${CHART})](javascript:alert(1))`);
    expect(links(page)).toEqual([["Image: a badge", CHART, "_blank"]]);
  });
});

// BeeverForge/beeverforge-panel#228, row X5 of docs/PARITY.md. As on the core's page, only an
// absolute http(s) address is a link; any other is text, and says where it pointed if it is kept.
describe("a link in Markdown", () => {
  it.each([
    ["[the spec](https://docs.example.com/spec)", "the spec", "https://docs.example.com/spec"],
    ["[the spec](HTTP://docs.example.com/spec)", "the spec", "http://docs.example.com/spec"],
    ["see https://docs.example.com/spec", "https://docs.example.com/spec", "https://docs.example.com/spec"],
    ["see www.example.com", "www.example.com", "http://www.example.com/"],
    ["[the spec][s]\n\n[s]: https://docs.example.com/spec", "the spec", "https://docs.example.com/spec"],
  ])("at a web address is a link, in a new tab: %s", (text, words, href) => {
    expect(links(shown(text))).toEqual([[words, href, "_blank"]]);
  });

  it.each([
    ["[run me](javascript:alert(1))", "run me"],
    ["[run me](JaVaScRiPt:alert(1))", "run me"],
    ["[run me](java&#x09;script:alert(1))", "run me"],
    ["[run me][x]\n\n[x]: javascript:alert(1)", "run me"],
    ["<javascript:alert(1)>", "javascript:alert(1)"],
    ["[a page](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)", "a page"],
    ["[old](vbscript:msgbox(1))", "old"],
    ["[write to us](mailto:ops@example.com)", "write to us (mailto:ops@example.com)"],
    ["ops@example.com", "ops@example.com"],
    ["[the spec](docs/spec.md)", "the spec (docs/spec.md)"],
    ["[docs/spec.md](docs/spec.md)", "docs/spec.md"],
    ["[see the docs](docs)", "see the docs (docs)"],
    ["[mail ops@example.com](mailto:ops@example.com)", "mail ops@example.com (mailto:ops@example.com)"],
    ["[a log](/p/acme/logs/7)", "a log (/p/acme/logs/7)"],
    ["[elsewhere](//evil.example/x)", "elsewhere (//evil.example/x)"],
    ["| cell |\n|---|\n| [run me](javascript:alert(1)) |", "cellrun me"],
  ])("anywhere else is text, never a link: %s", (text, words) => {
    const page = shown(text);
    expect(links(page)).toEqual([]);
    expect(page.textContent).toBe(words);
  });

  it("to a footnote is its mark, with no address said", () => {
    const page = shown("a claim[^1]\n\n[^1]: its source");
    expect(links(page)).toEqual([]);
    expect(page.textContent).not.toContain("#");
    expect(page.textContent).toContain("its source");
  });

  it("leaves no address in the page that is not a web one, whatever the text holds", () => {
    const page = shown(
      [
        "[a](javascript:alert(1)) [b](data:text/html,x) [c](vbscript:x) [d](mailto:a@b.example) [e](file:///etc/passwd)",
        "[f](relative/x) [g](/rooted/x) [h](//host.example/x) <javascript:alert(2)> a@b.example",
        "![i](javascript:alert(3)) [j](https://ok.example/)",
      ].join("\n\n"),
    );
    const addresses = [...page.querySelectorAll("[href], [src], [action], [formaction]")].map((el) => el.getAttribute("href") ?? el.getAttribute("src") ?? el.getAttribute("action") ?? el.getAttribute("formaction"));
    expect(addresses).toEqual(["https://ok.example/"]);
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

// BeeverForge/beeverforge-panel#13. What a card, a pull request or an agent writes is never markup:
// HTML in it, inline or as a block, with line breaks kept or not, adds no element and no handler.
describe("raw HTML in the text", () => {
  // Addresses with no scheme, so that GFM does not make a web link of them as text: any element
  // found below came from the HTML.
  const HOSTILE = [
    "<script>window.ran = true</script>",
    '<img src="x" onerror="window.ran = true">',
    '<iframe src="//evil.example/"></iframe>',
    '<a href="javascript:window.ran = true">click</a>',
    '<div onclick="window.ran = true" style="position:fixed">over everything</div>',
    "<svg><script>window.ran = true</script></svg>",
    '<form action="//evil.example/"><button>go</button></form>',
    "<style>body { display: none }</style>",
    '<meta http-equiv="refresh" content="0;url=//evil.example/">',
  ];
  const ELEMENTS = "script, img, iframe, a, div, span, svg, form, button, input, style, meta, object, embed, link, [onerror], [onclick], [style]";

  it.each(HOSTILE.flatMap((html) => [[`${html}`], [`text before ${html} and after`], [`- ${html}`]]))("adds no element: %s", (text) => {
    for (const breaks of [false, true]) {
      // Inside the component's own wrapper, which is the one element it always draws.
      const drawn = render(<Markdown breaks={breaks}>{text}</Markdown>).container.firstElementChild!;
      const added = [...drawn.querySelectorAll(ELEMENTS)].map((el) => el.outerHTML);
      expect(added, `breaks=${breaks}`).toEqual([]);
      cleanup();
    }
  });
});

// BeeverForge/beeverforge-panel#317. A text still being written ends with a caret, on the line being
// written: inside the paragraph, the item, the cell or the block that holds its last word.
describe("the caret of a text being written", () => {
  const parent = (text: string) => {
    const page = render(<Markdown caret>{text}</Markdown>).container;
    const carets = page.querySelectorAll("span[aria-hidden='true']");
    expect(carets).toHaveLength(1);
    expect(carets[0]!.nextSibling, "something is drawn after the caret").toBeNull();
    return { tag: carets[0]!.parentElement!.tagName, said: page.textContent!.trim() };
  };

  it.each([
    ["a paragraph", "One.\n\nTwo thr", "P"],
    ["a paragraph that ends in bold", "One **two**", "P"],
    ["a list item", "- one\n- two", "LI"],
    ["an item of a list in a list", "- one\n  - two", "LI"],
    ["an item whose text is a paragraph", "- one\n\n- two", "P"],
    ["a quote", "> one", "P"],
    ["a heading", "## One", "H2"],
    ["a table's cell", "| a | b |\n|---|---|\n| 1 | 2 |", "TD"],
    ["a code block not closed yet", "```\nconst a = 1;", "CODE"],
  ])("stands in %s", (_what, text, tag) => {
    expect(parent(text).tag).toBe(tag);
  });

  it("stands on the last line of a code block, not under it", () => {
    render(<Markdown caret>{"```\nconst a = 1;\n```"}</Markdown>);
    expect(document.querySelector("code")!.textContent).toBe("const a = 1;");
  });

  it("is not drawn for a text that is whole", () => {
    expect(shown("One.").querySelector("[aria-hidden]")).toBeNull();
  });
});
