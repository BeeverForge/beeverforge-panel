// Signing out, where the server says it is done. An address that is neither on the web nor on this
// deployment is never followed (#228): the control stays where it would be, says why it cannot be
// used, and goes nowhere, so a person is not left looking for a way out that vanished.
import type { ReactNode } from "react";

export const SIGN_OUT_UNREADABLE = "The server's sign-out address could not be read, so this page cannot sign you out.";

export function SignOut({ href, className, title, children }: { href: string | null; className?: string; title?: string; children: ReactNode }) {
  if (href) {
    return (
      <a className={className} href={href} title={title}>
        {children}
      </a>
    );
  }
  // A link that cannot be followed: no address, named as unavailable, with the reason.
  return (
    <span className={className} role="link" aria-disabled="true" title={SIGN_OUT_UNREADABLE}>
      {children}
      <span className="sr-only"> — unavailable: {SIGN_OUT_UNREADABLE}</span>
    </span>
  );
}
