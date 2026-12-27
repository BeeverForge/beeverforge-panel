// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#66. What a person types into a gate's dialog is not lost to the
// answer: a long instruction is not cut by the box and is refused, if at all, by the server in its
// own sentence, with the words still there; a refused release leaves its dialog open and filled; a
// release that could not be read says so; and Discard says what it leaves alone before it is
// confirmed. The dialogs are the real ones, opened from the real answers; the server is a stand-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineJob } from "../../api/types";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/may";
import { WORDS } from "../../testing/words";
import { Answers } from "./Answers";
import { usePending } from "./pending";

const server = vi.hoisted(() => ({
  gates: [] as { answer: string; instruction?: string }[],
  approvals: [] as { approver: string; password: string; version: string; comment: string }[],
  /** The sentence a gate answer is refused with, or null to accept it. */
  refuseGate: null as string | null,
  refuseApproval: null as string | null,
  /** An answer that never lands: the card is waiting on it. */
  hold: false,
  promote: "ok" as "ok" | "untagged" | "fails",
}));

vi.mock("../../api/actions", () => ({
  answerGate: async (_project: string, _issue: string, answer: string, instruction?: string) => {
    server.gates.push({ answer, instruction });
    if (server.hold) return new Promise(() => {});
    if (server.refuseGate) throw new Error(server.refuseGate);
    return { ok: true, message: "Sent back for one more pass." };
  },
  approveRelease: async (_project: string, _issue: string, body: { approver: string; password: string; version: string; comment: string }) => {
    server.approvals.push(body);
    if (server.refuseApproval) throw new Error(server.refuseApproval);
    return { ok: true };
  },
}));
vi.mock("../../api/http", async (original) => ({
  ...(await original<typeof import("../../api/http")>()),
  get: async (path: string) => {
    // A server that still needs a login and a password; the other ways are ApproveDialog.test.tsx's.
    if (path === "/api/v1/actions") return [{ name: "approve_prod", required: ["project", "issue", "approver", "password", "version"], optional: ["comment"] }];
    if (!path.startsWith("/api/v1/promote/")) return [];
    if (server.promote === "fails") throw new Error("the forge did not answer");
    return server.promote === "untagged" ? { latest_tag: null, suggestions: { patch: "0.0.1" } } : { latest_tag: "v1.2.0", suggestions: { patch: "v1.2.1", minor: "v1.3.0", major: "v2.0.0" } };
  },
}));

const gate: EngineJob = {
  project: "acme",
  issue: "7",
  status: "running",
  state: "awaiting_your_merge",
  need: "merge",
  action: { adjusts_left: 2 },
  options: [
    { key: "merge", label: "Merge" },
    { key: "adjust", label: "Adjust", consequence: "One more agent pass on the same branch." },
    { key: "discard", label: "Discard", consequence: "Closes the pull request without merging it." },
  ],
};
const release: EngineJob = { project: "acme", issue: "7", status: "running", state: "awaiting_approval", need: "approval", title: "Export the report" };

const draw = (kind: "merge" | "approval") => {
  render(
    <QueryClientProvider client={mayDoAll(new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
      <WordsContext.Provider value={WORDS}>
        <Answers project="acme" issue="7" kind={kind} job={kind === "merge" ? gate : release} />
      </WordsContext.Provider>
    </QueryClientProvider>,
  );
};

const LIMIT_SENTENCE = "that is 2500 characters and the limit is 2000 — it becomes an agent's instruction, so it has to stay a request rather than a document.";
const long = "x".repeat(2500);

beforeEach(() => {
  server.gates.length = 0;
  server.approvals.length = 0;
  server.refuseGate = null;
  server.refuseApproval = null;
  server.hold = false;
  server.promote = "ok";
});
afterEach(() => {
  cleanup();
  usePending.setState({ byJob: {} });
});

const openAdjust = async () => {
  draw("merge");
  fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
  return (await screen.findByLabelText("What should change")) as HTMLTextAreaElement;
};
const sendBack = () => fireEvent.click(screen.getByRole("button", { name: "Send back" }));

describe("sending a card back with words of one's own", () => {
  it("does not cut a longer paste, and says how many characters will be sent", async () => {
    const box = await openAdjust();
    expect(box.maxLength).toBe(-1);
    fireEvent.change(box, { target: { value: long } });
    expect(box.value).toHaveLength(2500);
    expect(screen.getByText("2500 characters — all of it reaches the agent")).toBeTruthy();
    expect(screen.queryByText(/2000/)).toBeNull();
  });

  // The core's tests/test_a_hostile_value_stays_data.py (#14): an instruction of blanks reaches no one.
  it("sends nothing while it holds only blanks", async () => {
    const box = await openAdjust();
    fireEvent.change(box, { target: { value: "  \n\t " } });
    expect((screen.getByRole("button", { name: "Send back" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(box.closest("form")!);
    await new Promise((r) => setTimeout(r, 20));
    expect(server.gates).toEqual([]);
  });

  it("sends all of it", async () => {
    const box = await openAdjust();
    fireEvent.change(box, { target: { value: long } });
    sendBack();
    await waitFor(() => expect(server.gates).toHaveLength(1));
    expect(server.gates[0]).toEqual({ answer: "adjust", instruction: long });
  });

  it("is refused by the server in its own sentence, and the dialog and the words stay", async () => {
    server.refuseGate = LIMIT_SENTENCE;
    const box = await openAdjust();
    fireEvent.change(box, { target: { value: long } });
    sendBack();
    expect((await screen.findByRole("alert")).textContent).toBe(LIMIT_SENTENCE);
    expect(screen.getByText("Send #7 back for one more pass")).toBeTruthy();
    expect((screen.getByLabelText("What should change") as HTMLTextAreaElement).value).toBe(long);
  });

  it("can be shortened and sent again after a refusal, and then closes", async () => {
    server.refuseGate = LIMIT_SENTENCE;
    const box = await openAdjust();
    fireEvent.change(box, { target: { value: long } });
    sendBack();
    await screen.findByRole("alert");
    server.refuseGate = null;
    fireEvent.change(box, { target: { value: "Keep the header row on an empty week." } });
    sendBack();
    await waitFor(() => expect(screen.queryByText("Send #7 back for one more pass")).toBeNull());
    expect(server.gates.map((g) => g.instruction)).toEqual([long, "Keep the header row on an empty week."]);
  });

  it("closes once the server has taken it", async () => {
    const box = await openAdjust();
    fireEvent.change(box, { target: { value: "Keep the header row." } });
    sendBack();
    await waitFor(() => expect(screen.queryByText("Send #7 back for one more pass")).toBeNull());
  });

  it("stays open, with its words, while the answer travels", async () => {
    server.hold = true;
    const box = await openAdjust();
    fireEvent.change(box, { target: { value: "Keep the header row." } });
    sendBack();
    await waitFor(() => expect(server.gates).toHaveLength(1));
    // The card says it is sending, and the dialog still holds what was typed.
    expect(screen.getByText("Send #7 back for one more pass")).toBeTruthy();
    expect((screen.getByLabelText("What should change") as HTMLTextAreaElement).value).toBe("Keep the header row.");
  });
});

describe("releasing to production", () => {
  const fill = async () => {
    draw("approval");
    fireEvent.click(screen.getByRole("button", { name: /Review and release/ }));
    fireEvent.change(await screen.findByLabelText("Approver login"), { target: { value: "ana" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "hunter2" } });
    fireEvent.change(screen.getByLabelText("Version to release"), { target: { value: "v1.2.9" } });
    fireEvent.change(screen.getByLabelText(/Comment/), { target: { value: "Fixes the weekly export." } });
  };
  const release9 = () => fireEvent.click(screen.getByRole("button", { name: "Release v1.2.9" }));
  const value = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;

  it("is refused with the server's sentence, and the dialog stays open and filled", async () => {
    server.refuseApproval = "that login may not approve a release of acme";
    await fill();
    release9();
    expect((await screen.findByRole("alert")).textContent).toBe("that login may not approve a release of acme");
    expect(screen.getByText("Release #7 to production")).toBeTruthy();
    expect(value("Approver login")).toBe("ana");
    expect(value("Password")).toBe("hunter2");
    expect(value("Version to release")).toBe("v1.2.9");
    expect(value(/Comment/)).toBe("Fixes the weekly export.");
  });

  it("can be corrected and sent again, and then closes", async () => {
    server.refuseApproval = "wrong password";
    await fill();
    release9();
    await screen.findByRole("alert");
    server.refuseApproval = null;
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct" } });
    release9();
    await waitFor(() => expect(screen.queryByText("Release #7 to production")).toBeNull());
    expect(server.approvals.map((a) => a.password)).toEqual(["hunter2", "correct"]);
  });

  it("closes once the server has accepted it", async () => {
    await fill();
    release9();
    await waitFor(() => expect(screen.queryByText("Release #7 to production")).toBeNull());
    expect(server.approvals).toHaveLength(1);
    expect(server.approvals[0]).toMatchObject({ approver: "ana", password: "hunter2", version: "v1.2.9", comment: "Fixes the weekly export." });
  });

  it("takes release notes of several lines and sends the line breaks as typed", async () => {
    await fill();
    const box = screen.getByLabelText(/Comment/);
    expect(box.tagName).toBe("TEXTAREA");
    expect(Number((box as HTMLTextAreaElement).rows)).toBeGreaterThanOrEqual(2);
    expect((box as HTMLTextAreaElement).placeholder).toBe("release notes");
    const notes = "Fixes the weekly export.\nAdds the header row.\n\nThanks, Ana.";
    fireEvent.change(box, { target: { value: notes } });
    expect(value(/Comment/)).toBe(notes);
    release9();
    await waitFor(() => expect(server.approvals).toHaveLength(1));
    expect(server.approvals[0]?.comment).toBe(notes);
  });

  it("says the latest release could not be read when its read failed, and never that none was tagged", async () => {
    server.promote = "fails";
    draw("approval");
    fireEvent.click(screen.getByRole("button", { name: /Review and release/ }));
    expect(await screen.findByText(/The latest release could not be read — the forge did not answer/)).toBeTruthy();
    expect(screen.queryByText(/No release has been tagged yet/)).toBeNull();
    // It can be asked again, and then says what it read.
    server.promote = "ok";
    fireEvent.click(screen.getByRole("button", { name: "Read it again" }));
    expect(await screen.findByText("In production now: v1.2.0")).toBeTruthy();
  });

  it("says no release has been tagged when the read found none", async () => {
    server.promote = "untagged";
    draw("approval");
    fireEvent.click(screen.getByRole("button", { name: /Review and release/ }));
    expect(await screen.findByText("No release has been tagged yet.")).toBeTruthy();
    expect(screen.queryByText(/could not be read/)).toBeNull();
  });
});

describe("discarding a card", () => {
  const discard = () => screen.getByRole("button", { name: "Discard" });

  it("says what stays before it is confirmed, and sends nothing until then", () => {
    draw("merge");
    expect(screen.queryByText(/the branch and its commits stay/)).toBeNull();
    fireEvent.click(discard());
    expect(screen.getByRole("button", { name: "Close the PR unmerged" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Nothing is deleted: the branch and its commits stay, so this can be picked up again.");
    expect(server.gates).toEqual([]);
  });

  it("is sent only by the second click", async () => {
    draw("merge");
    fireEvent.click(discard());
    fireEvent.click(screen.getByRole("button", { name: "Close the PR unmerged" }));
    await waitFor(() => expect(server.gates).toEqual([{ answer: "discard", instruction: undefined }]));
  });

  it("carries the server's own consequence on the button", () => {
    draw("merge");
    expect(discard().title).toBe("Closes the pull request without merging it.");
  });
});
