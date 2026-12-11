import { safeHref } from "../ui/safeHref";

/** Where a refused read sends the browser to sign in: the sign-in page the server named, told which
 *  page of the panel to come back to. Null when that page is neither on the web nor on this
 *  deployment: the browser is never sent to a `javascript:` or `data:` address (#228). */
export function signInAt(login: string, back: string): string | null {
  const page = safeHref(login);
  return page ? `${page}?next=${encodeURIComponent(back)}` : null;
}

/** Leaves the panel for `address`. Its own function so a test can see where the page would go:
 *  jsdom cannot leave a page, and a browser's `location` cannot be replaced. */
export const leaveFor = (address: string) => location.assign(address);
