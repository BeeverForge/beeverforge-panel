// What a merge gate's facts are made of, apart from how they are drawn (`GateFacts`): where the
// requester's acceptance is read from, and what the preview says. Kept out of the component's file
// so a hot reload of the component does not drop the state of the page.
import { useQuery } from "@tanstack/react-query";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import type { Accepted, EngineJob, GateLook, InboxItem } from "../../api/types";
import { safeHref } from "../../ui/safeHref";

/** The ground it is drawn on: the colour that is legible there is not the same on all three. */
export type Ground = "page" | "card" | "plate";

/** The requester's acceptance as the person merging should read it: the item the inbox gave, or
 *  the job's own row, which carries it too. */
export const acceptedOf = (need: InboxItem | undefined, job: EngineJob | undefined): Accepted | null => {
  const a = need?.accepted ?? job?.accepted;
  return a?.said ? a : null;
};

/** What was looked at before the production gate, from the inbox's item or the job's own row; null
 *  where the server said nothing that can be told: an older core sends no `look` at all, and one
 *  with no stage on a run recorded before `verified` was kept has neither to say. */
export const lookOf = (need: InboxItem | undefined, job: EngineJob | undefined): GateLook | null => {
  const look = need?.look ?? job?.look;
  return look && (look.stage || typeof look.verified === "boolean") ? look : null;
};

/** The address a person follows before a release: only an absolute http(s) one of a named stage. */
export const linkOfLook = (look: GateLook | null): string | null => (look?.stage ? safeHref(look.url, { rooted: false }) : null);

/** What the preview says at a merge gate: why it is out of date, whether or not it is up (the
 *  old page said so too, and the reason is about the head, not about whether anything runs), or
 *  that it is up; nothing when it is neither. Asked at most once a minute per card, and a read that
 *  fails says nothing: a line is drawn only for what was read, never for what is absent. Neither is it
 *  asked where the deployment offers no previews (#364). */
export function usePreviewAtGate(project: string, issue: string, atGate: boolean) {
  const enabled = useOffers().offers("preview") && atGate;
  const read = useQuery({ ...q.preview(project, issue), staleTime: 60_000, enabled: enabled && Boolean(project && issue) });
  // Not asked is not said either: another part of the page may have read it, and that answer is here too.
  const p = enabled ? read.data : undefined;
  if (!p) return null;
  if (p.stale?.length) return { kind: "stale" as const, said: p.stale[0]!, all: p.stale.join(" ") };
  if (p.live) return { kind: "up" as const, said: "", all: "" };
  return null;
}
