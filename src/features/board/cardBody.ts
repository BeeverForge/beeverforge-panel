// A card's body, as the form writes it and as the form can hold it. The form never reads a body
// itself: what a card holds is what the server's parser reads of it (`card_check`'s `fields`), and
// whether fields can hold the WHOLE body is asked here by writing them back and comparing, so a
// card with front matter, a wrapped bullet or a sentence under its criteria is edited as written
// and never through fields that would drop part of it on save (#70).

export interface Draft {
  objective: string;
  context: string;
  /** One entry per criterion. A scenario is ONE entry, its Given, When and Then on later lines. */
  criteria: string[];
  /** One item per line. */
  inScope: string;
  outScope: string;
}

export const EMPTY: Draft = { objective: "", context: "", criteria: [""], inScope: "", outScope: "" };

/** What the server's parser read of a body, as `card_check` answers it. */
export interface Fields {
  objective?: string | null;
  context?: string | null;
  criteria?: string[] | null;
  in_scope?: string[] | null;
  out_of_scope?: string[] | null;
}

/** The items of a scope box: one per line, whether or not it was typed with its `- `. */
const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.replace(/^\s*-\s+/, "").trim())
    .filter(Boolean);

/** One list item. A scenario is one criterion: its later lines are indented under its bullet, the
 *  shape the parser reads it back in. */
function bullet(text: string) {
  const [first, ...rest] = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return [`- ${first}`, ...rest.map((l) => `  ${l}`)].join("\n");
}

export function compose(d: Draft) {
  const parts: string[] = [];
  const text = (heading: string, value: string) => {
    if (value.trim()) parts.push(`## ${heading}\n${value.trim()}`);
  };
  const list = (heading: string, items: string[]) => {
    const kept = items.map((i) => i.trim()).filter(Boolean);
    if (kept.length) parts.push(`## ${heading}\n${kept.map(bullet).join("\n")}`);
  };
  text("Objective", d.objective);
  text("Context", d.context);
  list("Acceptance criteria", d.criteria);
  list("In scope", lines(d.inScope));
  list("Out of scope", lines(d.outScope));
  return parts.join("\n\n");
}

/** The form's fields for what the parser read. */
export function draftFrom(fields: Fields): Draft {
  const criteria = (fields.criteria ?? []).filter((c) => c.trim());
  return {
    objective: fields.objective ?? "",
    context: fields.context ?? "",
    criteria: criteria.length ? criteria : [""],
    inScope: (fields.in_scope ?? []).join("\n"),
    outScope: (fields.out_of_scope ?? []).join("\n"),
  };
}

/** Lines compared the way a person reads them: blank lines, indentation and a list marker are layout. */
const layoutless = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim().replace(/^-\s+/, ""))
    .filter(Boolean)
    .join("\n");

/** Whether `draft` holds the whole of `body`. Written back and compared, line by line: anything the
 *  fields have no place for (front matter, a paragraph above the first heading, a heading they do
 *  not have, a heading written twice, a sentence under the criteria that is not a criterion, a
 *  bullet wrapped over two lines) comes back missing, and the card is then edited as written. */
export const holds = (draft: Draft, body: string) => layoutless(compose(draft)) === layoutless(body);

export const sameDraft = (a: Draft, b: Draft) =>
  a.objective === b.objective &&
  a.context === b.context &&
  a.inScope === b.inScope &&
  a.outScope === b.outScope &&
  a.criteria.length === b.criteria.length &&
  a.criteria.every((c, i) => c === b.criteria[i]);

/** A scenario to start from: its Given, When and Then stay together, one criterion. */
export const SCENARIO = "Scenario: \nGiven \nWhen \nThen ";
