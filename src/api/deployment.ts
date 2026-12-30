// What the server says of the deployment this panel is open on (`/api/v1/whoami`, #365): its name, the page the
// panel was opened from, and what signing out ends. Each is left out where nobody said it, as by a core up to
// 0.4.3, and the page is then what it always was. None of them decides what a person may do: `useMay` does.
import { safeHref } from "../ui/safeHref";
import type { WhoamiRead } from "./types";

export interface Deployment {
  /** What people call it, or "". `display` is the person's name, and the vocabulary's `brand` the panel's. */
  name: string;
  /** Where Back goes, or null: an absolute http(s) address, whatever the server promised (#228). */
  back: { href: string; host: string } | null;
  /** What the way out is called. A value this panel does not know is as good as none. */
  signOut: "Sign out" | "Close this session";
}

export function deploymentOf(me: WhoamiRead | undefined, brand: string): Deployment {
  const said: unknown = me?.deployment_name;
  const name = typeof said === "string" ? said.trim() : "";
  const href = safeHref(me?.return_to, { rooted: false });
  return {
    // The panel's own name is in the bar already.
    name: name === brand ? "" : name,
    back: href ? { href, host: new URL(href).host } : null,
    signOut: signOutOf(me),
  };
}

export const signOutOf = (me: WhoamiRead | undefined): Deployment["signOut"] => (me?.logout_ends === "this_session" ? "Close this session" : "Sign out");
