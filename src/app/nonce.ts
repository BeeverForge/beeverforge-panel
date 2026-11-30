// The page's Content-Security-Policy allows no inline style except under a nonce the panel's image
// mints for each response. Two libraries insert a <style> of their own while the panel runs (the
// dialogs' and menus' scroll lock, and motion's layout animation); without the nonce the browser
// drops it and the page behind a dialog scrolls.
import { setNonce } from "get-nonce";

/** Takes the nonce this response was served with, and returns it. A server that mints none leaves
 *  the placeholder, which is harmless there: with no policy, no style is refused. */
export function adoptPageNonce(doc: Document = document): string | undefined {
  const meta = doc.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]');
  // A browser hides the attribute once a policy is in force, and keeps the value on the property.
  const nonce = meta?.nonce || meta?.getAttribute("nonce") || undefined;
  if (nonce) setNonce(nonce);
  return nonce;
}
