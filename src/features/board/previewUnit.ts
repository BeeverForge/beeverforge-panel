// The core defines the unit (BeeverForge/beeverforge-oss@45dc83a):
//   beeverforge/preview/__init__.py:80     `UNIT_RE` accepts only a number or `reqNNNN`;
//   beeverforge/preview/__init__.py:90-94  `card_of`: the trailing number of a ticket id is its preview unit;
//   beeverforge/preview/demand.py:181      the job offers the preview under `card_of(ticket.id)`.
/** The unit a preview is asked for by: the core accepts the card's trailing number (`PROJ-12` and
 *  `owner/repo#3` are 12 and 3), as the old panel sent it; a plain number or `reqNNNN` is as is. */
export function previewUnit(ref: string): string {
  if (/^(\d+|req\d+)$/.test(ref)) return ref;
  return /(\d+)$/.exec(ref)?.[1] ?? ref;
}
