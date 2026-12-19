import type { PreviewRead } from "../../api/types";
import { safeHref } from "../../ui/safeHref";

/** Where "Try it" and a preview link go: the first service, in the order the server gives them (it
 *  puts first the screens a person usually opens, `api/app.py::preview_link`), that has an address
 *  which may be followed (#228). Only while the preview runs. */
export function tryAddress(p: PreviewRead | undefined): string | null {
  if (!p?.live) return null;
  return (p.services ?? []).map((x) => safeHref(x.url)).find(Boolean) ?? null;
}
