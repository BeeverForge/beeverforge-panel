// Which area of the core a request is in, as the core's gate at `contract/core-ref` decides it
// (`beeverforge/api/app.py`): `_scope_of_path` gives the product area `/api/product/…` and
// `/api/act/product_…`, lets every credential read `/api/preview/…`, `/api/whoami`, the words, the
// version and what it may do, and keeps every other path under `/api/` for the floor, a route added later included;
// `_the_product_owners_board` lets a product credential read `/api/board/<project>`, and not with
// `pr`, which answers a pull request's code. A path under `/api/v1/` is in its unversioned alias's
// area. Streams and sockets are paths too.
const pathOf = (url: URL) => url.pathname.replace(/^\/api\/v1\//, "/api/");

/** Whether the core refuses a request to a credential for the product area alone (`["product"]`). */
export function isFloorRoute(address: string): boolean {
  const url = new URL(address, "http://panel.invalid");
  const path = pathOf(url);
  if (!path.startsWith("/api/")) return false;
  if (["/api/whoami", "/api/vocabulary", "/api/version", "/api/may"].includes(path)) return false;
  if (path.startsWith("/api/preview/")) return false;
  if (isProductRoute(address)) return false;
  if (/^\/api\/board\/[^/]+$/.test(path) && !url.searchParams.get("pr")) return false;
  return true;
}

/** Whether a request is in the product owner's area, which the core refuses a credential scoped
 *  without it: a board credential (`["floor"]`), or one scoped to no area (`[]`). */
export function isProductRoute(address: string): boolean {
  const path = pathOf(new URL(address, "http://panel.invalid"));
  return path.startsWith("/api/product/") || path.startsWith("/api/act/product_");
}
