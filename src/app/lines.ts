// Which line a page is about, when its address says it and when it does not.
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

/** Whether an address is the product room's, the one area a product-only credential may open. */
export const isProductAddress = (path: string) => /^\/(p\/[^/]+\/)?product(\/|$)/.test(path);
