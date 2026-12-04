// Card bodies and what the core's parser reads of each, as `card_check` answers it (`fields`).
// NOT WRITTEN BY HAND: every `fields` below is what `form_fields` in
// beeverforge/adapters/tracker/parse.py returned for its body, run at the core commit pinned in
// contract/core-ref (a855d238). The form's own reading of a card is the server's, never the
// panel's, so a test that needs one stands on these. Read them again when the pin moves.

export interface CardFields {
  objective: string;
  context: string;
  criteria: string[];
  in_scope: string[];
  out_of_scope: string[];
}

export const CARDS: Record<string, { about: string; body: string; fields: CardFields }> = {
  sections: {
    about: "A card written in the form's own sections",
    body: "## Objective\nReaders print the setup guide for site visits.\n\n## Context\nSite visits have no signal.\n\n## Acceptance criteria\n- printing a guide page drops the navigation\n- the page fits one sheet\n\n## In scope\n- the guide pages\n- the print stylesheet\n\n## Out of scope\n- the PDF export",
    fields: {"objective": "Readers print the setup guide for site visits.", "context": "Site visits have no signal.", "criteria": ["printing a guide page drops the navigation", "the page fits one sheet"], "in_scope": ["the guide pages", "the print stylesheet"], "out_of_scope": ["the PDF export"]},
  },
  scenario: {
    about: "A scenario: Given, When and Then are one criterion",
    body: "## Objective\nExport the reconciled lines.\n\n## Acceptance criteria\n- Scenario: a reconciled statement is exported\n  Given a statement that has been reconciled\n  When the week closes\n  Then a CSV with one row per line is written\n- the export never runs twice",
    fields: {"objective": "Export the reconciled lines.", "context": "", "criteria": ["Scenario: a reconciled statement is exported\nGiven a statement that has been reconciled\nWhen the week closes\nThen a CSV with one row per line is written", "the export never runs twice"], "in_scope": [], "out_of_scope": []},
  },
  scenarioPlain: {
    about: "A scenario on plain lines",
    body: "## Objective\nExport the reconciled lines.\n\n## Acceptance criteria\nScenario: a reconciled statement is exported\nGiven a statement that has been reconciled\nWhen the week closes\nThen a CSV with one row per line is written",
    fields: {"objective": "Export the reconciled lines.", "context": "", "criteria": ["Scenario: a reconciled statement is exported\nGiven a statement that has been reconciled\nWhen the week closes\nThen a CSV with one row per line is written"], "in_scope": [], "out_of_scope": []},
  },
  wrapped: {
    about: "A bullet wrapped over two lines",
    body: "## Objective\nCreate the file.\n\n## Acceptance criteria\n- the file is created\n  and never executed\n- the file is listed",
    fields: {"objective": "Create the file.", "context": "", "criteria": ["the file is created and never executed", "the file is listed"], "in_scope": [], "out_of_scope": []},
  },
  prose: {
    about: "A sentence under the criteria that is not a criterion",
    body: "## Objective\nCreate the file.\n\n## Acceptance criteria\nThese must all hold.\n\n- the file is created\n- the file is listed",
    fields: {"objective": "Create the file.", "context": "", "criteria": ["the file is created", "the file is listed"], "in_scope": [], "out_of_scope": []},
  },
  frontMatter: {
    about: "Front matter above the sections",
    body: "---\ndepends_on: ['#7']\nbase_branch: release/2\n---\n## Objective\nCreate the file.\n\n## Acceptance criteria\n- the file is created",
    fields: {"objective": "Create the file.", "context": "", "criteria": ["the file is created"], "in_scope": [], "out_of_scope": []},
  },
  repeated: {
    about: "A heading written twice",
    body: "## Objective\nCreate the file.\n\n## Context\nThe first thing said.\n\n## Acceptance criteria\n- the file is created\n\n## Context\nA second thing said.",
    fields: {"objective": "Create the file.", "context": "The first thing said.", "criteria": ["the file is created"], "in_scope": [], "out_of_scope": []},
  },
  alias: {
    about: "Headings in another language",
    body: "## Objetivo\nCriar o arquivo.\n\n## Critérios de aceite\n- o arquivo é criado\n\n## Escopo\n- o relatório",
    fields: {"objective": "Criar o arquivo.", "context": "", "criteria": ["o arquivo é criado"], "in_scope": ["o relatório"], "out_of_scope": []},
  },
  scopeProse: {
    about: "A sentence under a scope that is not an item",
    body: "## Objective\nCreate the file.\n\n## Acceptance criteria\n- the file is created\n\n## In scope\nOnly the reports.\n- the weekly report",
    fields: {"objective": "Create the file.", "context": "", "criteria": ["the file is created"], "in_scope": ["the weekly report"], "out_of_scope": []},
  },
  scopePlain: {
    about: "A scope written without bullets",
    body: "## Objective\nCreate the file.\n\n## Acceptance criteria\n- the file is created\n\n## In scope\nthe weekly report\nthe monthly report",
    fields: {"objective": "Create the file.", "context": "", "criteria": ["the file is created"], "in_scope": [], "out_of_scope": []},
  },
  preamble: {
    about: "A paragraph above the first heading",
    body: "Raised by the support team after the Tuesday call.\n\n## Objective\nCreate the file.\n\n## Acceptance criteria\n- the file is created",
    fields: {"objective": "Create the file.", "context": "", "criteria": ["the file is created"], "in_scope": [], "out_of_scope": []},
  },
  unknownSection: {
    about: "A heading the form has no field for",
    body: "## Objective\nCreate the file.\n\n## Acceptance criteria\n- the file is created\n\n## Housekeeping\nArchive the old export.",
    fields: {"objective": "Create the file.", "context": "", "criteria": ["the file is created"], "in_scope": [], "out_of_scope": []},
  },
  starBullets: {
    about: "Criteria bulleted with asterisks",
    body: "## Objective\nCreate the file.\n\n## Acceptance criteria\n* the file is created\n* the file is listed",
    fields: {"objective": "Create the file.", "context": "", "criteria": [], "in_scope": [], "out_of_scope": []},
  },
  blank: {
    about: "A card with no description",
    body: "",
    fields: {"objective": "", "context": "", "criteria": [], "in_scope": [], "out_of_scope": []},
  },
};
