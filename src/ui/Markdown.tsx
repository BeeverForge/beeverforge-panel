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

export function Markdown({ children }: { children: string }) {
  return (
    <div className={s.md}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children: c }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              <InLink.Provider value={true}>{c}</InLink.Provider>
            </a>
          ),
          img: ({ src, alt }) => <NamedImage address={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
