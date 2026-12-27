// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#372, held for #14. The core's tests/test_a_wedged_job_has_an_exit.py:
// a terminated workflow does not resume, and every surface that offers Stop says so before it is
// confirmed. A job nothing can reach is stopped from its card; the question names the cost.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineJob } from "../../api/types";
import { WordsContext } from "../../api/words";
import { mayDoAll } from "../../testing/may";
import { WORDS } from "../../testing/words";
import { Answers } from "./Answers";
import { usePending } from "./pending";

const server = vi.hoisted(() => ({ stopped: [] as { project: string; issue: string; reason?: string }[] }));
vi.mock("../../api/actions", () => ({
  stopJob: async (project: string, issue: string, reason?: string) => {
    server.stopped.push({ project, issue, reason });
    return { ok: true };
  },
}));

const wedged: EngineJob = { project: "acme", issue: "42", status: "running", state: "implementing", need: "wedged", wedged: true };

afterEach(() => {
  cleanup();
  server.stopped.length = 0;
  usePending.setState({ byJob: {} });
});

describe("Stop on a job nothing can reach", () => {
  it("asks first, and says the job does not resume", () => {
    render(
      <QueryClientProvider client={mayDoAll(new QueryClient())}>
        <WordsContext.Provider value={WORDS}>
          <Answers project="acme" issue="42" kind="wedged" job={wedged} />
        </WordsContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Stop/ }));
    const dialog = screen.getByRole("dialog", { name: "Stop #42?" });
    expect(dialog.textContent).toMatch(/does not resume/);
    expect(dialog.textContent).toMatch(/fresh job starts from the beginning/);
    // Asking is not stopping: nothing was sent until the person confirms.
    expect(server.stopped).toEqual([]);
  });
});
