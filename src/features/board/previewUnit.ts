/** The unit a preview is asked for by: the core accepts the card's trailing number (`PROJ-12` and
 *  `owner/repo#3` are 12 and 3), as the old panel sent it; a plain number or `reqNNNN` is as is. */
export function previewUnit(ref: string): string {
  if (/^(\d+|req\d+)$/.test(ref)) return ref;
  return /(\d+)$/.exec(ref)?.[1] ?? ref;
}
