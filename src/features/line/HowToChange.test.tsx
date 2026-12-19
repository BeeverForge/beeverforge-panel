// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#100 (B42, B43, B44; part of #14, #15), the remaining parts of the core's
// tests/test_the_panel_says_where_to_change_things.py, test_a_free_deployment_can_read_its_logs.py
// (the free counterparts of Logs, Parameters and Tasks), test_a_provider_is_named_by_its_own_row.py
// (the how-to draws the server's `hosted_boards`) and test_the_board_is_a_page_on_the_panel.py (the
// panel's own board is named before the hosted ones). The how-to is read as text, as a person reads it.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HowToChange } from "./HowToChange";

afterEach(cleanup);

const how = (boards?: string[]) => {
  const { container } = render(<HowToChange project="acme" hostedBoards={boards} />);
  return container.querySelector("details")!.textContent!.replace(/\s+/g, " ");
};
const paragraph = (text: string, lead: string) => text.slice(text.indexOf(lead));

describe("every setting names the command or the file that owns it", () => {
  it.each([
    "beeverforge project set-model acme <model>",
    "--role executor|reviewer|techlead|product",
    "beeverforge/org_defaults/roles",
    "merge_policy:",
    ".beeverforge/project.yaml",
    ".env.compose",
    "beeverforge project update acme …",
    "beeverforge project set-box-image acme <image>",
  ])("%s", (owed) => {
    expect(how()).toContain(owed);
  });
});

describe("the agents' prompts", () => {
  it("are named with the rebuild trap, the commands for published images and for a checkout, and the one voice with no file", () => {
    const near = paragraph(how(), "org_defaults/roles");
    expect(near).toContain("REVIEWER has no file");
    expect(near).toContain("baked into the worker image");
    expect(near).toContain("docker compose --env-file .env.compose pull");
    expect(near).toContain("docker compose --env-file .env.compose up -d");
    expect(near).toContain("docker compose --env-file .env.compose --profile build up -d --build");
  });
});

describe("the free way comes before the cloud's", () => {
  it.each([
    ["logs", "docker compose --env-file .env.compose logs -f worker", "log service"],
    ["secrets", "chmod 600", "parameter store"],
    ["boxes", "BEEVERFORGE_SANDBOX=container", "fargate"],
    ["a paused run", "BEEVERFORGE_RESUME_DIR", "BEEVERFORGE_RESUME_BUCKET"],
  ])("%s", (_what, free, cloud) => {
    const text = how();
    expect(text).toContain(free);
    expect(text).toContain(cloud);
    expect(text.indexOf(free)).toBeLessThan(text.indexOf(cloud));
  });

  it("says where each thing is on this machine, and `docker ps` for the boxes", () => {
    const text = how();
    expect(text).toContain("docker ps");
    expect(text).toContain("journal on this machine");
  });
});

describe("what it says about the rest of the page", () => {
  it("says a region shows only in a cloud, and a local deployment has none", () => {
    expect(how()).toContain("A region shows only once the deployment runs in a cloud; a local one has none.");
  });

  it("points at the Board columns panel in the direction it is drawn: below", () => {
    // The line page draws the settings and then the Board columns panel under them.
    const board = paragraph(how(), "Tracker, forge and board.");
    expect(board).toContain("Board columns panel below");
    expect(board).not.toContain("Board columns panel above");
  });
});

describe("the board", () => {
  it("names this panel's own board before the hosted ones, which are the server's names", () => {
    const board = paragraph(how(["GitHub Projects", "Jira", "Azure Boards"]), "Tracker, forge and board.");
    expect(board).toContain("GitHub Projects, Jira and Azure Boards are supported the same way");
    const own = board.indexOf("holds a board of its own");
    expect(own).toBeGreaterThan(0);
    for (const name of ["GitHub Projects", "Jira", "Azure Boards"]) expect(board.indexOf(name)).toBeGreaterThan(own);
  });

  it("names no hosted board the server did not send, and agrees the verb with one", () => {
    expect(how(["Trello"])).toContain("Trello is supported the same way");
    for (const none of [undefined, []]) {
      cleanup();
      const text = how(none);
      expect(text).toContain("holds a board of its own");
      expect(text).not.toContain("supported the same way");
      expect(text).not.toMatch(/GitHub|Jira|Azure/);
    }
  });
});
