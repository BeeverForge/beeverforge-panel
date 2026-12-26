// What says which page this is as somebody moves between them: the browser's title, and where the
// keyboard and a screen reader stand. The router swaps the page without a load, so neither happens
// by itself.
import { useEffect, useRef } from "react";
import { linePage, linePageOf } from "./lines";

const decoded = (part: string) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

/** The title of the page at an address: the page, then its line, then the deployment's name. The
 *  floor is the deployment's own page and takes its name alone. */
export function pageTitle(path: string, brand: string): string {
  const parts = path.split("/").filter(Boolean).map(decoded);
  const said = (...names: string[]) => [...names, brand].join(" · ");
  if (!parts.length) return brand;
  if (parts[0] === "logs" && parts.length === 1) return said("All runs");
  if (["product", "costs", "board"].includes(parts[0]!) && parts.length === 1) return said(linePage(parts[0] as "product" | "costs" | "board").label);
  const [root, line, page, sub, ref] = parts;
  if (root !== "p" || !line) return said("Page not found");
  if (!page || ["card", "pr", "preview"].includes(page)) return said(line);
  if (page === "logs" && sub) return said(`Log of #${sub}`, line);
  if (page === "costs" && sub === "tasks") return said(ref ? `Task #${ref}` : "Tasks that went badly", line);
  const on = linePageOf(path);
  return on ? said(linePage(on).label, line) : said("Page not found", line);
}

/** Keeps the browser's title on the page on screen. */
export function usePageTitle(path: string, brand: string) {
  useEffect(() => {
    document.title = pageTitle(path, brand);
  }, [path, brand]);
}

/** Following a link inside a page takes the link away with the page, and focus falls to the body: the
 *  next Tab starts at the top again, and a screen reader says nothing. The new page's heading takes
 *  it instead, once it is drawn. Focus that is somewhere, in the top bar or in a field the page
 *  chose, is left where it is, and so is the first page opened. */
export function useLandingFocus(shown: string) {
  const from = useRef(shown);
  useEffect(() => {
    if (from.current === shown) return;
    from.current = shown;
    const land = () => {
      const held = document.activeElement;
      if (held && held !== document.body) return true;
      const heading = document.querySelector<HTMLElement>("h1");
      if (!heading) return false;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      return true;
    };
    if (land()) return;
    // The page is loaded on demand, or draws its heading only once it has read what it shows.
    const drawn = new MutationObserver(() => {
      if (land()) drawn.disconnect();
    });
    drawn.observe(document.body, { childList: true, subtree: true });
    return () => drawn.disconnect();
  }, [shown]);
}