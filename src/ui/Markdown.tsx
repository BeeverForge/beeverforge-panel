// A card's or a pull request's own text. Raw HTML is never rendered — a card is written by people
// and agents, and what it says stays data. So is an image it names: it is never drawn, because
// drawing it makes the reader's browser request whatever address the author chose.
import { createContext, useContext } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import s from "./markdown.module.css";

const InLink = createContext(false);

/** An image, said: a link to follow when it is on the web, else what it is and where it points. */
function NamedImage({ address, alt }: { address: string; alt: string }) {
  const linked = useContext(InLink);
  const name = alt || address;
  const said = name ? `Image: ${name}` : "Image";
  // A badge inside a link is that link's name: a link cannot hold another.
  if (linked) return said;
  if (/^https?:\/\//i.test(address)) {
    return (
      <a href={address} target="_blank" rel="noreferrer noopener">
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
 *  of `**x**`, not a spaced `2 * 3`) is made `**x**`. Code spans and fences are left as written. */
function singleStarBold(text: string): string {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : part.replace(/(^|[^*\w\\])\*(?![\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, "$1**$2**")))
    .join("");
}

export function Markdown({
  children,
  breaks = false,
  starBold = false,
}: {
  children: string;
  /** Keep each written line break. */
  breaks?: boolean;
  /** Read Slack's `*bold*` as bold. */
  starBold?: boolean;
}) {
  const text = starBold ? singleStarBold(children) : children;
  return (
    <div className={s.md}>
      <ReactMarkdown
        remarkPlugins={breaks ? [remarkGfm, dropDisclosureTags, keepLineBreaks] : [remarkGfm, dropDisclosureTags]}
        components={{
          a: ({ href, children: c }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              <InLink.Provider value={true}>{c}</InLink.Provider>
            </a>
          ),
          img: ({ src, alt }) => <NamedImage address={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
