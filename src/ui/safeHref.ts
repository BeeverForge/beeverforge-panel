// Where a link built from what the server or a person sent may point. The core's page passes every
// such address through `safeUrl`; this is the panel's one copy of that rule (#13, #228), so a page
// never decides it on its own. A `javascript:` address is stopped twice already, by React 19 and by
// the image's `default-src 'self'`, but a `data:`, `vbscript:`, `mailto:` or relative one is not,
// and neither of those is a promise this code makes.

/**
 * The address to link to, or null when it must not be a link: an absolute http(s) address, or,
 * unless `rooted` is false, a path on this deployment (the server's own pages, its sign-in).
 *
 * Refused: any other scheme (`javascript:`, `data:`, `vbscript:`, `mailto:`, `file:`), a path not
 * rooted at `/` (it would resolve against whatever page draws it), one with no scheme that names a
 * host (`//host`, `/\host`, `/<tab>/host`: a browser reads each as another host), and anything that
 * does not parse. What is returned is the address as the browser reads it, so what was checked is
 * what is followed.
 */
export function safeHref(sent: unknown, { rooted = true }: { rooted?: boolean } = {}): string | null {
  if (typeof sent !== "string" || !sent) return null;
  let url: URL;
  try {
    url = new URL(sent, window.location.origin);
  } catch {
    return null;
  }
  // The scheme is read from what was sent, before the parser drops a tab or a leading space, and
  // with its slashes: `http:host` is a host to one page and a path to another.
  if (/^https?:\/\//i.test(sent)) return url.href;
  // A path on this deployment. Anything else that parses has another scheme, or is relative.
  return rooted && sent.startsWith("/") && url.origin === window.location.origin ? url.href : null;
}
