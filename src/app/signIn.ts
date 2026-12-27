import { safeHref } from "../ui/safeHref";

/** Where a refused read sends the browser to sign in: the sign-in page the server named, told which
 *  page of the panel to come back to. Null when that page is neither on the web nor on this
 *  deployment: the browser is never sent to a `javascript:` or `data:` address (#228). */
export function signInAt(login: string, back: string): string | null {
  const page = safeHref(login);
  return page ? `${page}?next=${encodeURIComponent(back)}` : null;
}

/** The core's sign-in page. */
export const SIGN_IN = "/auth/login";

/** Where a person proves again that it is them, before a production release counts, told which page to
 *  come back to. Written here, as the core's page writes it, and never read out of the refusal's
 *  sentence: what the sentence says decides only whether the link is offered. */
export const stepUpAt = (back: string) => `${SIGN_IN}?step_up=1&next=${encodeURIComponent(back)}`;

/** Leaves the panel for `address`. Its own function so a test can see where the page would go:
 *  jsdom cannot leave a page, and a browser's `location` cannot be replaced. */
export const leaveFor = (address: string) => location.assign(address);
