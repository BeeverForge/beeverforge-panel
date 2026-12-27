// Which line a page is about, when its address says it and when it does not, and the pages a line
// has.
const LAST_LINE = "bf.line";

export function lastLine(): string {
  try {
    return localStorage.getItem(LAST_LINE) ?? "";
  } catch {
    return "";
  }
}

export function rememberLine(name: string) {
  try {
    localStorage.setItem(LAST_LINE, name);
  } catch {
    /* private mode: the line is forgotten with the tab */
  }
}

/** The line an address naming none opens: the one visited last while it is still among `names`,
 *  else the first. */
export function landingLine(names: string[]): string | undefined {
  const last = lastLine();
  return names.includes(last) ? last : names[0];
}

/** Whether an address is the product owner's room: `/product`, or a line's own. */
export const isProductRoom = (path: string) => /^\/(p\/[^/]+\/)?product(\/|$)/.test(path);

/** Whether a page uses the whole screen instead of stopping at `--page-max` (#103): the floor, whose
 *  cabinet needs the width to show its stations, the board, whose columns scroll sideways so a wider
 *  screen shows more of them, and the product room with its requirements page. A line's page, its
 *  logs and its costs are read, and stop. */
export const fillsTheScreen = (path: string) => path === "/" || isProductRoom(path) || /^\/(p\/[^/]+\/)?board\/?$/.test(path);

/** The line a product room's address names; none for `/product`. */
export function roomLine(path: string): string | undefined {
  const found = /^\/p\/([^/]+)\/product(\/|$)/.exec(path)?.[1];
  if (found === undefined) return undefined;
  try {
    return decodeURIComponent(found);
  } catch {
    return found;
  }
}

/** Whether an address is a line's board. */
export const isBoardAddress = (path: string) => /^\/p\/[^/]+\/board\/?$/.test(path);

/** What a credential replaced under the page did to it (#435): it moved the person to the product
 *  room, or turned the board they stay on read only, as the core's `movedNotice` says. */
export const sessionChanged = (who: string, to: "room" | "board") =>
  `This browser's session changed${who ? ` — now ${who}` : ""}, ${to === "board" ? "and that sign-in may only read this board, so it is read only now." : "so this page moved to the product room."}`;

/** Whether an address is one a product-only credential may open: the product room, its line's
 *  board, which it reads and does not write, and the card, pull request and preview links, which
 *  take it to its room (`LinkLanding`, #248). */
export const isProductAddress = (path: string) =>
  isProductRoom(path) || isBoardAddress(path) || /^\/p\/[^/]+\/(card|pr|preview)\/[^/]+\/?$/.test(path);

/** A line's pages, in the order the top bar offers them. The requirements are a page of the line
 *  beside the product's (#225, decision 7), at an address under the product's, so a product
 *  credential, which may open the product's addresses only, opens it too. The product owner's page is
 *  called the room (#367): "Product" is the thing being built, and names no page. Its address and its
 *  key here keep the word. */
export const LINE_PAGES = [
  { page: "line", label: "Line", icon: "line", to: "/p/$project" },
  { page: "board", label: "Board", icon: "board", to: "/p/$project/board" },
  { page: "logs", label: "Logs", icon: "logs", to: "/p/$project/logs" },
  { page: "costs", label: "Costs", icon: "costs", to: "/p/$project/costs" },
  { page: "product", label: "Room", icon: "product", to: "/p/$project/product" },
  { page: "requirements", label: "Requirements", icon: "requirements", to: "/p/$project/product/requirements" },
] as const;

export type LinePage = (typeof LINE_PAGES)[number]["page"];

export const linePage = (page: LinePage) => LINE_PAGES.find((p) => p.page === page)!;

/** The pages a line has only where it has a product role. */
export const isProductPage = (page: LinePage | undefined) => page === "product" || page === "requirements";

/** Which of a line's pages an address is on; none when the address is not a line's. */
export function linePageOf(path: string): LinePage | undefined {
  const found = /^\/p\/[^/]+(?:\/([^/]+)(?:\/([^/]+))?)?/.exec(path);
  if (!found) return undefined;
  const page = found[1] === "product" && found[2] === "requirements" ? "requirements" : (found[1] ?? "line");
  return LINE_PAGES.find((p) => p.page === page)?.page;
}

/** Whether a line may be offered its product room. `products` is the list of the lines that have
 *  the role, or undefined while it is unread: an unread list hides nothing, and the room says why
 *  it cannot open. */
export const mayHaveProduct = (line: string, products: string[] | undefined) => !products || products.includes(line);

/** Whether the shell reads the product list for the dock. Never in the product room, which offers no
 *  dock and reads nothing the room does not need (#269): its page asks for the list itself. */
export const dockReadsProducts = (on: { line: string | undefined; known: boolean; noProduct: boolean; path: string }) =>
  on.line !== undefined && on.known && !on.noProduct && !isProductRoom(on.path);

/** Whether a page offers the product dock (#96): a project's page that is not the product room's own,
 *  for a credential with the product area, of a project that may have a product role. A list of the
 *  products not read yet hides nothing, as the line's own bar does for its room. */
export const productDockOffered = (on: { line: string | undefined; known: boolean; noProduct: boolean; path: string; products: string[] | undefined }) =>
  on.line !== undefined && on.known && !on.noProduct && !isProductRoom(on.path) && mayHaveProduct(on.line, on.products);

/** The page that choosing another line opens: the same one, unless that line has no such page. */
export const samePageOn = (page: LinePage | undefined, line: string, products: string[] | undefined): LinePage =>
  !page || (isProductPage(page) && !mayHaveProduct(line, products)) ? "line" : page;
