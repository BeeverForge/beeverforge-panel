// The labels a person chose on a project's Board, kept in this browser only: one entry per project,
// never sent anywhere. An empty choice is not kept, so clearing the filter forgets it.
const key = (project: string) => `bf.board.labels.${encodeURIComponent(project)}`;
const MAX_LABELS = 200;

export function rememberedLabels(project: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key(project)) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((l): l is string => typeof l === "string").slice(0, MAX_LABELS);
  } catch {
    return [];
  }
}

export function rememberLabels(project: string, labels: string[]) {
  try {
    if (labels.length === 0) localStorage.removeItem(key(project));
    else localStorage.setItem(key(project), JSON.stringify(labels));
  } catch {
    /* private mode or a full store: the choice lasts only while the page is open */
  }
}
