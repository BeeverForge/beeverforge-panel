// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#34: on a project that renamed its columns, a stage read from a
// column's name called the backlog the queue, offered a new card two columns the board did not
// have, and stayed silent when a card was queued. These run the form and the writes on such a board.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act as flush, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keys } from "../../api/queries";
import type { BoardRead } from "../../api/types";
import { useToasts } from "../../ui/toast";
import { usePickup } from "../answer/useAnswer";
import { CardForm } from "./CardForm";
import { pickupOnSentence, queueOf, roleOf } from "./columns";
import { useBoardWrites } from "./useBoard";

const server = vi.hoisted(() => ({
  acts: [] as { name: string; params: Record<string, unknown> }[],
  board: undefined as unknown,
}));

vi.mock("../../api/actions", () => ({
  act: async (name: string, params: Record<string, unknown>) => {
    server.acts.push({ name, params });
    return { ok: true, message: "done", data: { refusal: "" } };
  },
  setPickup: async () => ({ ok: true }),
}));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async () => {
    if (!server.board) throw new Error("the board could not be reached");
    return server.board;
  },
}));

/** A Jira project mapping the backlog to "To Do" and the queue to "Ready for Work". */
const RENAMED: BoardRead = {
  board: true,
  columns: ["To Do", "Ready for Work", "Blocked", "Parking"],
  column_keys: ["backlog", "todo", "needs_action", ""],
  pickup_column: "Ready for Work",
  backlog_column: "To Do",
  cards: [{ ref: "7", column: "To Do", title: "Export the report" }],
};

let client: QueryClient;
const within = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const said = () => useToasts.getState().toasts.map((t) => [t.title, t.body]);
const created = () => server.acts.filter((a) => a.name === "card_create").map((a) => a.params.column);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.acts.length = 0;
  server.board = undefined;
  useToasts.setState({ toasts: [] });
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe("what a column is for", () => {
  it("is the server's stage, whatever the column is called", () => {
    expect(RENAMED.columns!.map((c) => roleOf(RENAMED, c).key)).toEqual(["backlog", "todo", "needs_action", ""]);
    expect(RENAMED.columns!.map((c) => roleOf(RENAMED, c).queue)).toEqual([false, true, false, false]);
    expect(RENAMED.columns!.map((c) => roleOf(RENAMED, c).person)).toEqual([true, true, false, false]);
    expect(roleOf(RENAMED, "To Do").hint).toBe("Cards nobody has queued yet");
  });

  it("is not guessed on a core that does not say it", () => {
    const old: BoardRead = { board: true, columns: ["To Do", "Done"] };
    expect(roleOf(old, "To Do")).toEqual({ key: "", hint: "", queue: false, person: true });
    expect(queueOf(old)).toBeNull();
  });

  it("names a queue only when the board has it", () => {
    const missing: BoardRead = { ...RENAMED, pickup_column: "TO-DO" };
    expect(queueOf(missing)).toBeNull();
    expect(pickupOnSentence(missing)).toContain("“TO-DO”, which this board does not have");
    expect(pickupOnSentence(RENAMED)).toBe("Pickup is on — the next card in Ready for Work will be taken");
    expect(pickupOnSentence(undefined)).toBe("Pickup is on — the next card in the queue will be taken");
  });
});

describe("a new card", () => {
  const open = (board?: BoardRead) => {
    render(<CardForm project="acme" board={board} onClose={() => {}} />, { wrapper: within });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Print the guide" } });
  };

  it("is offered the project's own two columns, and goes to its backlog", async () => {
    open(RENAMED);
    expect(screen.getByRole("radio", { name: /not queued yet\s*To Do/ })).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
    await waitFor(() => expect(created()).toEqual(["To Do"]));
  });

  it("is queued in the project's own queue", async () => {
    open(RENAMED);
    fireEvent.click(screen.getByRole("radio", { name: /the queue.*Ready for Work/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create and queue" }));
    await waitFor(() => expect(created()).toEqual(["Ready for Work"]));
  });

  it("names no column on a board with no backlog", async () => {
    open({ ...RENAMED, columns: ["To Do", "Done"], column_keys: ["todo", "done"], pickup_column: "To Do", backlog_column: null });
    fireEvent.click(screen.getByRole("button", { name: "Create card" }));
    await waitFor(() => expect(created()).toEqual([""]));
  });

  it("offers no queue the board does not have", () => {
    open({ ...RENAMED, pickup_column: "TO-DO" });
    expect(screen.getAllByRole("radio")).toHaveLength(1);
  });
});

describe("queueing a card", () => {
  const move = async (column: string) => {
    client.setQueryData(keys.board("acme"), RENAMED);
    const { result } = renderHook(() => useBoardWrites("acme"), { wrapper: within });
    await flush(() => result.current.move.mutateAsync({ issue: "7", column }));
  };

  it("is said when the card lands in the project's queue", async () => {
    await move("Ready for Work");
    expect(said()).toEqual([["#7 is in the queue", "Pickup takes it in order — the line runs one card at a time."]]);
  });

  it("is not said of another column, whatever it is called", async () => {
    await move("To Do");
    expect(said()).toEqual([["#7", "done"]]);
  });
});

describe("turning pickup on", () => {
  const turnOn = async () => {
    const { result } = renderHook(() => usePickup(), { wrapper: within });
    await flush(() => result.current.mutateAsync({ project: "acme", enabled: true }));
    await waitFor(() => expect(said()).toHaveLength(1));
    return said()[0]![1];
  };

  it("names the project's own queue", async () => {
    server.board = RENAMED;
    expect(await turnOn()).toBe("Pickup is on — the next card in Ready for Work will be taken");
  });

  it("still says it is on when the board cannot be read", async () => {
    expect(await turnOn()).toBe("Pickup is on — the next card in the queue will be taken");
  });
});
