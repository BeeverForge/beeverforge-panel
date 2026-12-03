// BeeverForge/beeverforge-panel#70. Whether a form can hold a card is asked by writing what the
// server's parser read back and comparing it with the body. These run that on card bodies and
// readings taken from the core's own parser (`src/testing/cardFields.ts`), not from this panel's.
import { describe, expect, it } from "vitest";
import { CARDS } from "../../testing/cardFields";
import { compose, draftFrom, EMPTY, holds, SCENARIO, sameDraft } from "./cardBody";

const draftOf = (card: keyof typeof CARDS) => draftFrom(CARDS[card]!.fields);

describe("a card the fields hold whole", () => {
  it.each(["sections", "scenario", "scenarioPlain", "blank"])("%s is held, and writes back what it read", (card) => {
    expect(holds(draftOf(card), CARDS[card]!.body)).toBe(true);
  });

  it("writes the form's own sections back byte for byte", () => {
    expect(compose(draftOf("sections"))).toBe(CARDS.sections!.body);
  });

  it("writes a scenario as ONE criterion: its steps indented under the bullet", () => {
    const written = compose(draftOf("scenario"));
    expect(written).toContain("- Scenario: a reconciled statement is exported\n  Given a statement that has been reconciled\n  When the week closes\n  Then a CSV with one row per line is written\n- the export never runs twice");
    expect(draftOf("scenario").criteria).toHaveLength(2);
  });
});

describe("a card the fields would not hold whole", () => {
  it.each([
    ["wrapped", "a bullet wrapped over two lines is read as one criterion"],
    ["prose", "a sentence under the criteria is not a criterion"],
    ["frontMatter", "front matter has no field"],
    ["repeated", "a repeated heading is read once"],
    ["scopeProse", "a sentence under a scope is not an item"],
    ["scopePlain", "scope lines without a list marker are not items"],
    ["preamble", "a paragraph above the first heading has no field"],
    ["unknownSection", "a heading with no field"],
    ["starBullets", "asterisk bullets are not read as criteria"],
    ["alias", "headings in another language would be rewritten under English ones"],
  ])("%s is edited as written: %s", (card) => {
    expect(holds(draftOf(card), CARDS[card]!.body)).toBe(false);
  });

  it("would lose text the fields do not hold, which is why it is not held", () => {
    // What saving through the fields would have sent for a card with a sentence under its criteria.
    const sent = compose(draftOf("prose"));
    expect(sent).not.toContain("These must all hold.");
    // Front matter and a repeated heading, too.
    expect(compose(draftOf("frontMatter"))).not.toContain("base_branch");
    expect(compose(draftOf("repeated"))).not.toContain("A second thing said.");
  });
});

describe("a scope box", () => {
  it("saves each line as a list item, typed with its marker or without it", () => {
    const written = compose({ ...EMPTY, objective: "x", criteria: ["a"], inScope: "the guide pages\n- the print stylesheet\n\n  the footer", outScope: "the PDF export" });
    expect(written).toContain("## In scope\n- the guide pages\n- the print stylesheet\n- the footer");
    expect(written).toContain("## Out of scope\n- the PDF export");
  });

  it("reads the server's items back one per line", () => {
    expect(draftOf("sections").inScope).toBe("the guide pages\nthe print stylesheet");
  });
});

describe("a scenario written in the form", () => {
  it("is one criterion with its steps kept together", () => {
    const written = compose({ ...EMPTY, criteria: ["Scenario: export\nGiven a closed week\n\nWhen it runs\nThen a CSV is written"] });
    expect(written).toBe("## Acceptance criteria\n- Scenario: export\n  Given a closed week\n  When it runs\n  Then a CSV is written");
  });

  it("starts from a scenario with its Given, When and Then in place", () => {
    expect(SCENARIO.split("\n").map((l) => l.trim().split(" ")[0])).toEqual(["Scenario:", "Given", "When", "Then"]);
  });
});

describe("a draft left as it was opened", () => {
  it("is the same draft, and a changed one is not", () => {
    expect(sameDraft(draftOf("scenario"), draftOf("scenario"))).toBe(true);
    expect(sameDraft(draftOf("scenario"), { ...draftOf("scenario"), criteria: ["only one"] })).toBe(false);
    expect(sameDraft(draftOf("sections"), { ...draftOf("sections"), inScope: "the guide pages" })).toBe(false);
  });
});
