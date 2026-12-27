// What a person typed for a release, kept while they are away signing in again. In this tab only
// (`sessionStorage`), under one key, and never a credential: the version and the comment.
const KEY = "beeverforge_release";

export interface KeptRelease {
  project: string;
  issue: string;
  version: string;
  comment: string;
}

/** Named field by field, so that nothing else a caller holds is ever written. A browser that keeps
 *  nothing for the page loses what was typed, and the sign-in goes on. */
export function keepRelease({ project, issue, version, comment }: KeptRelease) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ project, issue, version, comment }));
  } catch {
    // Blocked storage.
  }
}

/** Whether what is kept is this job's. It is left where it is: the job it is for may be drawn next. */
export const isKept = (project: string, issue: string) => read(project, issue) !== null;

/** What was kept for this job, once: it is removed whichever job asks, since a release opened by hand
 *  for another one means the first was given up. */
export function takeKept(project: string, issue: string): KeptRelease | null {
  const kept = read(project, issue);
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Blocked storage.
  }
  return kept;
}

function read(project: string, issue: string): KeptRelease | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<KeptRelease> | null;
    if (kept?.project !== project || kept.issue !== issue) return null;
    return { project, issue, version: String(kept.version ?? ""), comment: String(kept.comment ?? "") };
  } catch {
    return null;
  }
}
