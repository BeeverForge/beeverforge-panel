// Whether the core refuses a request to a credential for the product area alone (`scopes:
// ["product"]`). Read from the core's gate at `contract/core-ref` (`beeverforge/api/app.py`):
// `_scope_of_path` gives the product area `/api/product/…` and `/api/act/product_…`, lets every
// credential read `/api/preview/…`, `/api/whoami` and the words, and keeps every other path under
// `/api/` for the floor, a route added later included; `_the_product_owners_board` lets a product
// credential read `/api/board/<project>`, and not with `pr`, which answers a pull request's code.
// A path under `/api/v1/` is in its unversioned alias's area. Streams and sockets are paths too.
export function isFloorRoute(address: string): boolean {
  const url = new URL(address, "http://panel.invalid");
  const path = url.pathname.replace(/^\/api\/v1\//, "/api/");
  if (!path.startsWith("/api/")) return false;
  if (path === "/api/whoami" || path === "/api/vocabulary") return false;
  if (path.startsWith("/api/preview/")) return false;
  if (path.startsWith("/api/product/") || path.startsWith("/api/act/product_")) return false;
  if (/^\/api\/board\/[^/]+$/.test(path) && !url.searchParams.get("pr")) return false;
  return true;
}
