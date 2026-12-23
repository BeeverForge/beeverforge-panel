// A card's or a pull request's own text. Raw HTML is never rendered — a card is written by people
// and agents, and what it says stays data. So is an image it names: it is never drawn, because
// drawing it makes the reader's browser request whatever address the author chose. And so is a
// link anywhere but on the web: only an absolute http(s) address is followed (#228), as on the
// core's page, where anything else stays text.
import { createContext, useContext, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { safeHref } from "./safeHref";
import s from "./markdown.module.css";

const InLink = createContext(false);

/** An image, said: a link to follow when it is on the web, else what it is and where it points. */
function NamedImage({ address, alt }: { address: string; alt: string }) {
  const linked = useContext(InLink);
  const name = alt || address;
  const said = name ? `Image: ${name}` : "Image";
  // A badge inside a link is that link's name: a link cannot hold another.
  if (linked) return said;
  const web = safeHref(address, { rooted: false });
  if (web) {
    return (
      <a href={web} target="_blank" rel="noreferrer noopener">
        {said}
      </a>
    );
  }
  return alt && address ? `${said} (${address})` : said;
}

/** The part of a Markdown tree this reads: a node, its text, and the nodes under it. */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
}

const wordsOf = (node?: MdNode): string => (!node ? "" : node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(wordsOf).join(""));

/** A link, followed only at a web address. Any other is its own words, with the address beside
 *  them where Markdown kept one (it drops `javascript:`, `data:` and `vbscript:`) and the words do
 *  not already spell it, as an image at such an address is said. A relative address would resolve
 *  against the panel, not where its author meant; `#` points inside the text and is not said. */
function TextLink({ href, node, children }: { href?: string; node?: MdNode; children?: ReactNode }) {
  const web = safeHref(href, { rooted: false });
  if (web) {
    return (
      <a href={web} target="_blank" rel="noreferrer noopener">
        <InLink.Provider value={true}>{children}</InLink.Provider>
      </a>
    );
  }
  const address = href ?? "";
  // Words that are the address already say where it points: a bare e-mail address is linked to
  // `mailto:` itself. Words that only hold it somewhere (`[see the docs](docs)`) do not.
  const words = wordsOf(node).trim();
  const spelled = words === address || words === address.replace(/^[a-z][a-z\d+.-]*:/i, "");
  return (
    <>
      {children}
      {address && !address.startsWith("#") && !spelled ? ` (${address})` : null}
    </>
  );
}

/** Every line break written inside a paragraph is kept as one, where Markdown would join the two
 *  lines into one. A comment is written in a box, line by line, and read the way it was typed.
 *  Code keeps its lines anyway: it is not `text`. */
function keepLineBreaks() {
  const walk = (node: MdNode) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== "text" || !child.value?.includes("\n")) {
        walk(child);
        return [child];
      }
      return child.value.split("\n").flatMap((line, i): MdNode[] => (i ? [{ type: "break" }, { type: "text", value: line }] : [{ type: "text", value: line }]));
    });
  };
  return (tree: MdNode) => walk(tree);
}

/** A collapsible section is written as HTML, which is never rendered: its tags are dropped and what
 *  they held is read as plain text, the summary on its own line. Any other HTML stays text. */
function dropDisclosureTags() {
  const tag = /<\/?(?:details|summary)(?:\s[^<>]*)?>/gi;
  const walk = (node: MdNode) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child): MdNode[] => {
      if (child.type !== "html") {
        walk(child);
        return [child];
      }
      const value = child.value ?? "";
      // Only a details or summary tag is rewritten; any other HTML is returned as it was.
      if (!/^\s*<\/?(?:details|summary)(?:[\s>/])/i.test(value)) return [child];
      const rest = value.replace(/<\/summary\s*>/gi, "\n").replace(tag, "");
      if (node.type === "root") {
        const text = rest.trim();
        return text ? [{ type: "paragraph", children: [{ type: "text", value: text }] }] : [];
      }
      // Inline, the summary stays apart from what follows it.
      if (!rest.trim()) return rest.includes("\n") ? [{ type: "text", value: "\n" }] : [];
      return [{ type: "text", value: rest }];
    });
  };
  return (tree: MdNode) => walk(tree);
}

/** Slack writes bold as `*x*`; Markdown reads that as italic. A `*x*` standing on its own (not part
 *  of `**x**`, not a spaced `2 * 3`) is made `**x**`. Code spans, fenced (``` or ~~~) and indented blocks are left as written. */
function singleStarBold(text: string): string {
  const bold = (s: string) =>
    s
      .split(/(`[^`\n]*`)/)
      .map((part, i) => (i % 2 ? part : part.replace(/(^|[^*\w\\])\*(?![\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, "$1**$2**")))
      .join("");
  const out: string[] = [];
  let fence: string | null = null; // the marker that opened the fence in force
  let blankBefore = true; // an indented line is code only at the start or after a blank line
  let prose: string[] = [];
  const flush = () => {
    if (prose.length) out.push(bold(prose.join("\n")));
    prose = [];
  };
  for (const line of text.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      out.push(line);
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.slice(line.indexOf(mark) + mark.length).trim()) fence = null;
    } else if (mark) {
      flush();
      out.push(line);
      fence = mark;
    } else if (blankBefore && /^(?: {4}|\t)\S/.test(line)) {
      flush();
      out.push(line);
      blankBefore = false;
      continue;
    } else if (out.length && !prose.length && /^(?: {4}|\t)/.test(line) && !blankBefore) {
      out.push(line);
    } else {
      prose.push(line);
    }
    blankBefore = !line.trim();
  }
  flush();
  return out.join("\n");
}

interface HtmlNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HtmlNode[];
}

/** What a caret is put inside of; anything else that ends the text (bold, a link, a rule) it follows. */
const HOLDS_LINES = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "table", "thead", "tbody", "tr", "th", "td"]);

/** A caret after the last word, inside the paragraph, the list item, the cell or the code block that
 *  holds it: on the line being written, never on one of its own under the text. */
function endWithCaret() {
  return (tree: HtmlNode) => {
    let at = tree;
    for (;;) {
      const last = [...(at.children ?? [])].reverse().find((c) => c.type !== "text" || c.value?.trim());
      const inside = last?.type === "element" && (HOLDS_LINES.has(last.tagName ?? "") || (at.tagName === "pre" && last.tagName === "code"));
      if (!inside) break;
      at = last;
    }
    // A code block's text ends with a line break of Markdown's own, which would put it a line below.
    const end = at.children?.at(-1);
    if (at.tagName === "code" && end?.type === "text") end.value = end.value?.replace(/\n$/, "");
    at.children = [...(at.children ?? []), { type: "element", tagName: "span", properties: { className: [s.caret], ariaHidden: "true" }, children: [] }];
  };
}

export function Markdown({
  children,
  breaks = false,
  starBold = false,
  compact = false,
  caret = false,
}: {
  children: string;
  /** Keep each written line break. */
  breaks?: boolean;
  /** Read Slack's `*bold*` as bold. */
  starBold?: boolean;
  /** Inherit the surrounding size, spacing and colour instead of setting its own. */
  compact?: boolean;
  /** The text is still being written: a caret stands after its last word. */
  caret?: boolean;
}) {
  const text = starBold ? singleStarBold(children) : children;
  return (
    <div className={compact ? `${s.md} ${s.compact}` : s.md}>
      <ReactMarkdown
        remarkPlugins={breaks ? [remarkGfm, dropDisclosureTags, keepLineBreaks] : [remarkGfm, dropDisclosureTags]}
        rehypePlugins={caret ? [endWithCaret] : []}
        components={{
          a: ({ href, node, children: c }) => (
            <TextLink href={href} node={node as MdNode | undefined}>
              {c}
            </TextLink>
          ),
          img: ({ src, alt }) => <NamedImage address={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
