// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#70. Opening a card to correct it and saving it unchanged must send
// the body it had; switching between sections and markdown must never lose text; each scope line is
// saved as a list item; a scenario written in the form stays one criterion. The form is the real
// one. The server's reading of a body (`card_check`'s `fields`) is the core's own parser's, taken
// from `src/testing/cardFields.ts`, so the form is held to what the server reads and not to what
// this panel would guess.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CARDS } from "../../testing/cardFields";
import { mayDoAll } from "../../testing/mayDoAll";
import { useToasts } from "../../ui/toast";
import { CardForm } from "./CardForm";

const server = vi.hoisted(() => ({
  acts: [] as { name: string; params: Record<string, unknown> }[],
  reads: new Map<string, unknown>(),
  /** A body the server cannot be asked about: `card_check` fails. */
  down: false,
  /** A write whose answer never came back. */
  lose: null as Error | null,
  /** While set, a write waits for it before it answers. */
  hold: null as Promise<void> | null,
  /** What a create answers with. */
  made: { issue: "99", refusal: "" } as { issue: string; refusal: string },
}));

vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, unknown>) => {
    server.acts.push({ name, params });
    if (name === "card_check") {
      if (server.down) throw new Error("the board could not be reached");
      return {
        ok: true,
        message: "",
        data: {
          refusal: "",
          fields: server.reads.get(params.body as string) ?? null,
        },
      };
    }
    if (server.hold) await server.hold;
    if (server.lose) throw server.lose;
    return {
      ok: true,
      message: "done",
      data: name === "card_create" ? { ...server.made } : {},
    };
  },
}));

let client: QueryClient;
const within = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

const edit = (body: string, title = "Export the report") =>
  render(
    <CardForm
      project="acme"
      editing={{ ref: "7", title, body }}
      onClose={() => {}}
    />,
    { wrapper: within },
  );
const open = () =>
  render(<CardForm project="acme" onClose={() => {}} />, { wrapper: within });
const sent = (name: string) =>
  server.acts.filter((a) => a.name === name).map((a) => a.params);
const saveBody = () => sent("card_edit").at(-1)?.body;
const save = async () => {
  const button = await screen.findByRole("button", { name: "Save" });
  await waitFor(() =>
    expect((button as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(button);
  await waitFor(() => expect(sent("card_edit")).toHaveLength(1));
};
const asText = () =>
  screen.getByLabelText("Description, as written") as HTMLTextAreaElement;

beforeEach(() => {
  client = mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  server.acts.length = 0;
  server.down = false;
  server.lose = null;
  server.hold = null;
  server.made = { issue: "99", refusal: "" };
  useToasts.setState({ toasts: [] });
  server.reads = new Map(Object.values(CARDS).map((c) => [c.body, c.fields]));
});
afterEach(() => {
  cleanup();
  client.clear();
});

it("opens on the title, which is what is written first", async () => {
  open();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Title")));
});

describe("opening a card and saving it unchanged", () => {
  it.each(Object.entries(CARDS))(
    "sends the body it had: %s",
    async (_name, card) => {
      edit(card.body);
      await save();
      expect(saveBody()).toBe(card.body);
    },
  );

  it("sends the body it had when the server could not be asked", async () => {
    server.down = true;
    edit(CARDS.scenario!.body);
    await save();
    expect(saveBody()).toBe(CARDS.scenario!.body);
    expect(asText().value).toBe(CARDS.scenario!.body);
  });

  it("sends the body it had when the server did not say how it reads it", async () => {
    server.reads.clear();
    edit(CARDS.sections!.body);
    await save();
    expect(saveBody()).toBe(CARDS.sections!.body);
  });

  it("cannot be saved while the card is still being read", async () => {
    edit(CARDS.sections!.body);
    expect(
      (screen.getByRole("button", { name: "Save" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await screen.findByLabelText("Criterion 1");
  });
});

describe("a card the form holds whole", () => {
  it("opens in its fields, a scenario as one criterion", async () => {
    edit(CARDS.scenario!.body);
    const first = (await screen.findByLabelText(
      "Criterion 1",
    )) as HTMLTextAreaElement;
    expect(first.value).toBe(
      "Scenario: a reconciled statement is exported\nGiven a statement that has been reconciled\nWhen the week closes\nThen a CSV with one row per line is written",
    );
    expect(
      (screen.getByLabelText("Criterion 2") as HTMLTextAreaElement).value,
    ).toBe("the export never runs twice");
    expect(screen.queryByLabelText("Criterion 3")).toBeNull();
  });

  it("changes only what was changed, and keeps the rest as it was", async () => {
    edit(CARDS.sections!.body);
    fireEvent.change(await screen.findByLabelText("Criterion 2"), {
      target: { value: "the page fits two sheets" },
    });
    await save();
    expect(saveBody()).toBe(
      CARDS.sections!.body.replace(
        "the page fits one sheet",
        "the page fits two sheets",
      ),
    );
  });
});

describe("a card the form cannot hold whole", () => {
  it.each([
    "wrapped",
    "prose",
    "frontMatter",
    "repeated",
    "scopeProse",
    "preamble",
    "unknownSection",
  ])("%s is edited as written, and says why", async (name) => {
    edit(CARDS[name]!.body);
    await screen.findByLabelText("Description, as written");
    expect(asText().value).toBe(CARDS[name]!.body);
    expect(
      screen.getByText(
        /edited as written rather than through fields that would drop part of it/,
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Criterion 1")).toBeNull();
  });

  it("keeps every word of it when it is edited", async () => {
    const body = CARDS.prose!.body;
    edit(body);
    await screen.findByLabelText("Description, as written");
    fireEvent.change(asText(), {
      target: {
        value: body.replace("the file is listed", "the file is listed twice"),
      },
    });
    await save();
    expect(saveBody()).toBe(
      body.replace("the file is listed", "the file is listed twice"),
    );
    expect(saveBody()).toContain("These must all hold.");
  });
});

describe("switching between sections and markdown", () => {
  it("keeps a held card whole there and back, and saves the body it had", async () => {
    edit(CARDS.scenario!.body);
    await screen.findByLabelText("Criterion 1");
    fireEvent.click(
      screen.getByRole("button", { name: "Write it as markdown" }),
    );
    expect(asText().value).toBe(CARDS.scenario!.body);
    fireEvent.click(
      screen.getByRole("button", { name: "Write it in sections" }),
    );
    expect(
      ((await screen.findByLabelText("Criterion 1")) as HTMLTextAreaElement)
        .value,
    ).toContain("Given a statement that has been reconciled");
    await save();
    expect(saveBody()).toBe(CARDS.scenario!.body);
  });

  it.each(["frontMatter", "prose", "repeated", "wrapped"])(
    "does not empty text the fields cannot hold: %s",
    async (name) => {
      open();
      fireEvent.click(
        screen.getByRole("button", { name: "Write it as markdown" }),
      );
      fireEvent.change(asText(), { target: { value: CARDS[name]!.body } });
      fireEvent.click(
        screen.getByRole("button", { name: "Write it in sections" }),
      );
      expect(
        await screen.findByText(
          /edited as written rather than through fields that would drop part of it/,
        ),
      ).toBeTruthy();
      expect(asText().value).toBe(CARDS[name]!.body);
      expect(screen.queryByLabelText("Criterion 1")).toBeNull();
    },
  );

  it("does not empty text when the server could not be asked", async () => {
    open();
    fireEvent.click(
      screen.getByRole("button", { name: "Write it as markdown" }),
    );
    fireEvent.change(asText(), { target: { value: CARDS.sections!.body } });
    server.down = true;
    fireEvent.click(
      screen.getByRole("button", { name: "Write it in sections" }),
    );
    expect(
      await screen.findByText(
        /could not be read into fields \(the board could not be reached\), so it stays as written/,
      ),
    ).toBeTruthy();
    expect(asText().value).toBe(CARDS.sections!.body);
  });

  it("goes back to fields for text they hold whole", async () => {
    open();
    fireEvent.click(
      screen.getByRole("button", { name: "Write it as markdown" }),
    );
    fireEvent.change(asText(), { target: { value: CARDS.sections!.body } });
    fireEvent.click(
      screen.getByRole("button", { name: "Write it in sections" }),
    );
    expect(
      ((await screen.findByLabelText("Criterion 1")) as HTMLTextAreaElement)
        .value,
    ).toBe("printing a guide page drops the navigation");
  });
});

describe("a new card", () => {
  const created = () => sent("card_create").at(-1)?.body as string;
  const create = async () => {
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Print the guide" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
    await waitFor(() => expect(sent("card_create")).toHaveLength(1));
  };

  it("saves each scope line as a list item, typed with its marker or without it", async () => {
    open();
    fireEvent.change(screen.getByLabelText(/Objective/), {
      target: { value: "Readers print the guide." },
    });
    fireEvent.change(screen.getByLabelText("Criterion 1"), {
      target: { value: "the page fits one sheet" },
    });
    fireEvent.change(screen.getByLabelText("In scope"), {
      target: {
        value: "the guide pages\n- the print stylesheet\n\nthe footer",
      },
    });
    fireEvent.change(screen.getByLabelText("Out of scope"), {
      target: { value: "the PDF export" },
    });
    await create();
    expect(created()).toContain(
      "## In scope\n- the guide pages\n- the print stylesheet\n- the footer",
    );
    expect(created()).toContain("## Out of scope\n- the PDF export");
  });

  it("can add a scenario, and a multi-line one stays one criterion", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Criterion 1"), {
      target: { value: "the page fits one sheet" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add a scenario" }));
    const scenario = screen.getByLabelText(
      "Criterion 2",
    ) as HTMLTextAreaElement;
    expect(scenario.value.split("\n")).toHaveLength(4);
    expect(scenario.rows).toBe(4);
    fireEvent.change(scenario, {
      target: {
        value:
          "Scenario: print\nGiven a guide page\nWhen it is printed\nThen the navigation is dropped",
      },
    });
    await create();
    expect(created()).toBe(
      "## Acceptance criteria\n- the page fits one sheet\n- Scenario: print\n  Given a guide page\n  When it is printed\n  Then the navigation is dropped",
    );
    // One scenario, one bullet: its steps are not criteria of their own.
    expect(
      created()
        .split("\n")
        .filter((l) => l.startsWith("- ")),
    ).toHaveLength(2);
  });

  it("lets a criterion run over several lines", async () => {
    open();
    const first = screen.getByLabelText("Criterion 1") as HTMLTextAreaElement;
    fireEvent.change(first, {
      target: { value: "the file is created\nand never executed" },
    });
    expect(first.rows).toBe(2);
    await create();
    expect(created()).toBe(
      "## Acceptance criteria\n- the file is created\n  and never executed",
    );
  });
});

describe("after a card is created", () => {
  const submit = (onCreated: (ref: string) => void, onClose = () => {}) => {
    render(
      <CardForm project="acme" onClose={onClose} onCreated={onCreated} />,
      { wrapper: within },
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Print the guide" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
  };

  it("opens the new card, and says it as success", async () => {
    const onCreated = vi.fn();
    submit(onCreated);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("99"));
    expect(useToasts.getState().toasts.map((t) => t.tone)).toEqual(["ok"]);
  });

  it("says a refused pickup as a warning, not as success, and still opens the card", async () => {
    server.made = { issue: "99", refusal: "no acceptance criteria" };
    const onCreated = vi.fn();
    submit(onCreated);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("99"));
    const [t] = useToasts.getState().toasts;
    expect(t?.tone).toBe("warn");
    expect(t?.body).toBe("no acceptance criteria");
  });

  it("closes the form when the server names no card", async () => {
    server.made = { issue: "", refusal: "" };
    const onCreated = vi.fn();
    const onClose = vi.fn();
    submit(onCreated, onClose);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe("a save whose answer was lost", () => {
  // The board as it was before the draft, and as it is read again after the lost save: the cards
  // that were already there are not offered as the one just saved (#285).
  const BEFORE = { cards: [{ ref: "3", title: "Export the report", column: "Backlog" }, { ref: "4", title: "Other", column: "Backlog" }] };
  const AFTER = {
    cards: [
      { ref: "3", title: "Export the report", column: "Backlog" },
      { ref: "4", title: "Other", column: "Backlog" },
      { ref: "5", title: "Export the report", column: "Backlog" },
      { ref: "6", title: "Another title", column: "Backlog" },
    ],
  };
  const reading = { current: (() => Promise.resolve(AFTER)) as () => Promise<unknown> };
  let get: ReturnType<typeof vi.spyOn>;
  beforeEach(async () => {
    const http = await import("../../api/http");
    reading.current = () => Promise.resolve(AFTER);
    get = vi.spyOn(http, "get").mockImplementation((() => reading.current()) as never);
  });
  afterEach(() => get.mockRestore());
  const lostCreate = async (props: { board?: typeof BEFORE; onCreated?: (ref: string) => void; onClose?: () => void } = {}) => {
    const { Unreachable } = await import("../../api/http");
    server.lose = new Unreachable(new Error("network"));
    render(<CardForm project="acme" board={"board" in props ? props.board : BEFORE} onClose={props.onClose ?? (() => {})} onCreated={props.onCreated} />, { wrapper: within });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Export the report" } });
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
    return screen.findByRole("alert");
  };

  it("says it is unconfirmed, keeps the draft, and offers only the cards that were not on the board when it was opened", async () => {
    const notice = await lostCreate();
    expect(notice.textContent).toMatch(/unconfirmed/i);
    expect(notice.textContent).not.toMatch(/not done/i);
    const open = await screen.findByRole("button", { name: "Open #5" });
    expect(notice.textContent).toMatch(/may not be yours/);
    // #3 carries the title but was there before the draft: it is not offered; nor is a card of another title.
    expect(notice.textContent).not.toContain("#3");
    expect(screen.queryByRole("button", { name: "Open #3" })).toBeNull();
    expect(notice.textContent).not.toContain("#6");
    expect(open).toBeTruthy();
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Export the report");
  });

  it("says no new card has appeared, not that none carries the title, when only old ones do", async () => {
    reading.current = () => Promise.resolve(BEFORE);
    const notice = await lostCreate();
    await waitFor(() => expect(notice.textContent).toMatch(/No new card with this title has appeared/));
    expect(notice.textContent).not.toContain("#3");
  });

  it("opens an offered card from the form, which closes the draft", async () => {
    const onCreated = vi.fn();
    await lostCreate({ onCreated });
    fireEvent.click(await screen.findByRole("button", { name: "Open #5" }));
    expect(onCreated).toHaveBeenCalledWith("5");
  });

  it("offers the cards of the title that was sent, not of the one typed since", async () => {
    await lostCreate();
    await screen.findByRole("button", { name: "Open #5" });
    // The person keeps editing and changes the title: the card the lost save may have made still carries the old one.
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A different title" } });
    expect(screen.getByRole("button", { name: "Open #5" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).not.toMatch(/No new card/);
  });

  it("closes the form itself when it is not told where an opened card goes", async () => {
    const onClose = vi.fn();
    await lostCreate({ onClose });
    fireEvent.click(await screen.findByRole("button", { name: "Open #5" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("opens none of them while a retry is on its way", async () => {
    const onCreated = vi.fn();
    await lostCreate({ onCreated });
    const open = await screen.findByRole("button", { name: "Open #5" });
    let answer = () => {};
    server.hold = new Promise<void>((resolve) => (answer = resolve));
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
    await waitFor(() => expect(sent("card_create")).toHaveLength(2));
    expect((screen.getByRole("button", { name: "Open #5" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(open);
    expect(onCreated).not.toHaveBeenCalled();
    answer();
    server.hold = null;
  });

  it("says the save is unconfirmed before the board has been read again", async () => {
    let answer = (_: unknown) => {};
    reading.current = () => new Promise((resolve) => (answer = resolve));
    const notice = await lostCreate();
    expect(notice.textContent).toMatch(/unconfirmed/i);
    expect(screen.getByText("Reading the board again…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open #5" })).toBeNull();
    answer(AFTER);
    expect(await screen.findByRole("button", { name: "Open #5" })).toBeTruthy();
    expect(screen.queryByText("Reading the board again…")).toBeNull();
  });

  it("says nothing about matches when the board cannot be read again, not even from the read before the save", async () => {
    reading.current = () => Promise.reject(new Error("the board could not be reached"));
    const notice = await lostCreate();
    await waitFor(() => expect(notice.textContent).toMatch(/could not be read again/));
    expect(notice.textContent).not.toMatch(/#3|#5|No new card|No card/);
    expect(screen.queryByRole("button", { name: /Open #/ })).toBeNull();
  });

  it("says nothing about matches when the board had not been read when the form was opened", async () => {
    const notice = await lostCreate({ board: undefined });
    await waitFor(() => expect(notice.textContent).toMatch(/had not been read when this form was opened/));
    expect(screen.queryByRole("button", { name: /Open #/ })).toBeNull();
    expect(notice.textContent).not.toMatch(/#5|No new card/);
  });

  it("gives up on a board read that stalls, and says so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      reading.current = () => new Promise(() => {});
      const notice = await lostCreate();
      expect(screen.getByText("Reading the board again…")).toBeTruthy();
      await vi.advanceTimersByTimeAsync(8001);
      await waitFor(() => expect(notice.textContent).toMatch(/could not be read again/));
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not changed by a read of the board that answers after the retry was answered", async () => {
    let late = (_: unknown) => {};
    reading.current = () => new Promise((resolve) => (late = resolve));
    const onCreated = vi.fn();
    await lostCreate({ onCreated });
    // Saved again, and this time answered: the form moves on to the card it made.
    server.lose = null;
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("99"));
    late(AFTER);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: "Open #5" })).toBeNull();
    expect(onCreated).toHaveBeenCalledTimes(1);
  });
  it("lists no same-title card when an edit's answer is lost, and asks to check the board", async () => {
    const { Unreachable } = await import("../../api/http");
    server.lose = new Unreachable(new Error("network"));
    const board = {
      cards: [
        { ref: "3", title: "Renamed", column: "Backlog" },
        { ref: "5", title: "Old", column: "Backlog" },
      ],
    };
    render(
      <CardForm
        project="acme"
        board={board}
        editing={{ ref: "5", title: "Old", body: "" }}
        onClose={() => {}}
      />,
      { wrapper: within },
    );
    const title = await screen.findByLabelText("Title");
    fireEvent.change(title, { target: { value: "Renamed" } });
    fireEvent.click(await screen.findByRole("button", { name: /save/i }));
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toMatch(/unconfirmed/i);
    expect(notice.textContent).toMatch(/check the board before saving again/i);
    // The board holds #3 under the draft's title, yet an edit cannot make a duplicate: no card is listed.
    expect(notice.textContent).not.toContain("#3");
    expect(notice.textContent).not.toContain("#5");
    expect(notice.textContent).not.toMatch(/already on the board/i);
    expect(notice.querySelector("ul")).toBeNull();
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Renamed");
  });

  it.each(["502", "504", "abort"])(
    "treats %s as a lost response",
    async (kind) => {
      const { Refusal } = await import("../../api/http");
      server.lose =
        kind === "abort"
          ? Object.assign(new Error("aborted"), { name: "AbortError" })
          : new Refusal(Number(kind), "gateway");
      render(
        <CardForm project="acme" board={{ cards: [] }} onClose={() => {}} />,
        { wrapper: within },
      );
      fireEvent.change(screen.getByLabelText("Title"), {
        target: { value: "X" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Create card" }));
      expect((await screen.findByRole("alert")).textContent).toMatch(
        /unconfirmed/i,
      );
    },
  );

  it("keeps a real refusal as not done", async () => {
    const { Refusal } = await import("../../api/http");
    server.lose = new Refusal(422, { detail: "title too long" });
    render(
      <CardForm project="acme" board={{ cards: [] }} onClose={() => {}} />,
      { wrapper: within },
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "X" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
    await vi.waitFor(() =>
      expect(server.acts.some((a) => a.name === "card_create")).toBe(true),
    );
    // Said in the form (#338) as what it is, and never as a save nobody confirmed.
    await vi.waitFor(() => expect(screen.getByRole("alert").textContent).toBe("title too long"));
  });
});

describe("an edit that was only partly applied", () => {
  const partly = async (code = "unavailable", changed: string | null = "title") => {
    const { Refusal } = await import("../../api/http");
    server.lose = new Refusal(503, { ok: false, code, message: "only title of #7 changed - the rest of the edit did not: the forge was down.", data: { ...(changed === null ? {} : { changed }), reason: "unavailable" } });
  };
  const reread = (answer: () => Response | Promise<Response>) => vi.stubGlobal("fetch", async () => answer());
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
  const submit = async () => {
    const { within: inside } = await import("@testing-library/react");
    fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Typed title" } });
    fireEvent.click(await screen.findByRole("button", { name: /save/i }));
    const form = screen.getByLabelText("Title").closest("form") as HTMLElement;
    return inside(form);
  };
  afterEach(() => vi.unstubAllGlobals());

  it("says so once, in the form, and replaces the form with the card as the server now has it", async () => {
    await partly();
    const now = "## Objective\nNow on the server";
    server.reads.set(now, { objective: "Now on the server", context: "", criteria: [], in_scope: [], out_of_scope: [] });
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(String(url));
      return json({ card: { ref: "7", title: "Saved title", body: now } });
    });
    edit("## Objective\nOld", "Old title");
    const form = await submit();
    const notice = await form.findByRole("alert");
    expect(notice.textContent).toMatch(/partly applied/i);
    expect(notice.textContent).toContain("only title of #7 changed");
    await waitFor(() => expect(form.getByRole("alert").textContent).toMatch(/what you typed was replaced/));
    await waitFor(() => expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Saved title"));
    expect(fetched.some((u) => u.includes("card=7"))).toBe(true);
    await waitFor(() => expect((screen.getByLabelText(/Objective/) as HTMLTextAreaElement).value).toBe("Now on the server"));
  });

  it("is not partial when unavailable names nothing that changed", async () => {
    await partly("unavailable", null);
    edit("## Objective\nOld", "Old title");
    const form = await submit();
    await waitFor(() => expect(sent("card_edit")).toHaveLength(1));
    expect(form.queryByText(/partly applied/i)).toBeNull();
  });

  it.each([
    ["no card", {}],
    ["a card that is not readable", { card: { ref: "7", readable: false, title: "", body: "" } }],
    ["a body that is not text", { card: { ref: "7", title: "T", body: null } }],
  ])("keeps what was typed when the re-read answers %s", async (_n, answer) => {
    await partly();
    reread(() => json(answer));
    edit("## Objective\nOld", "Old title");
    const form = await submit();
    await waitFor(() => expect(form.getByRole("alert").textContent).toMatch(/could not be read again/));
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Typed title");
    expect(asText().value).toBe("## Objective\nOld");
  });

  it("keeps what was typed when the re-read fails", async () => {
    await partly();
    reread(() => {
      throw new Error("offline");
    });
    edit("## Objective\nOld", "Old title");
    const form = await submit();
    await waitFor(() => expect(form.getByRole("alert").textContent).toMatch(/could not be read again \(/));
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Typed title");
  });
});
