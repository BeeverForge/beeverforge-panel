// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewRead } from "../../api/types";
import { Preview } from "./Preview";

const fixture = vi.hoisted(() => ({
  data: {} as PreviewRead,
  /** A read that fails, with this sentence, instead of answering `data`. */
  refusal: "",
  /** While set, a read waits for it before it answers. */
  held: null as Promise<void> | null,
  now: Date.UTC(2026, 0, 2, 12),
}));

vi.mock("../../api/queries", () => ({
  keys: { preview: (project: string, unit: string) => ["preview", project, unit] },
  q: {
    preview: (project: string, unit: string) => ({
      queryKey: ["preview", project, unit],
      queryFn: async () => {
        if (fixture.held) await fixture.held;
        if (fixture.refusal) throw new Error(fixture.refusal);
        return fixture.data;
      },
      staleTime: Infinity,
    }),
  },
}));
vi.mock("../../live/clock", async (original) => ({
  ...await original<typeof import("../../live/clock")>(),
  useNow: () => fixture.now,
}));

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  fixture.refusal = "";
  fixture.held = null;
});

it("does not treat the starting sentence as a starting state", async () => {
  fixture.data = {
    state: "ended", live: false, starting: "Building the change", headline: "The preview ended",
    can_start: true,
  };
  render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByText("The preview ended")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Start it again" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Take it down" })).toBeNull();
});

it("shows a live preview's Unix-second timestamps as current times", async () => {
  fixture.data = {
    state: "live", live: true, starting: "Building the change", headline: "The change is running",
    started_at: fixture.now / 1000 - 120, expires_at: fixture.now / 1000 + 3600,
    services: [{ name: "web", url: "https://preview.example/", from_change: true }],
  };
  render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "Try it" })).toBeTruthy();
  expect(screen.getByText(/started 2 minutes ago/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Take it down" })).toBeTruthy();
});

it.each([["PROJ-12", "12"], ["owner/repo#3", "3"]])("posts the verbs of %s to unit %s", async (ref, unit) => {
  const { previewUnit } = await import("./previewUnit");
  const { vi: v } = await import("vitest");
  const http = await import("../../api/http");
  const post = v.spyOn(http, "post").mockResolvedValue({ state: "starting", message: "" } as never);
  const { previewVerb } = await import("../../api/actions");
  for (const verb of ["start", "stop", "rebuild"] as const) await previewVerb("p", previewUnit(ref), verb);
  expect(post.mock.calls.map((c) => c[0])).toEqual(["start", "stop", "rebuild"].map((x) => `/api/preview/p/${unit}/${x}`));
  post.mockRestore();
});

it("shows no stray 0 when a live preview has no expiry time", async () => {
  fixture.data = {
    state: "live", live: true, starting: "", headline: "The change is running",
    started_at: 0, expires_at: 0,
    services: [{ name: "web", url: "https://preview.example/", from_change: true }],
  };
  const { container } = render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "Try it" })).toBeTruthy();
  expect(container.textContent).not.toMatch(/0$/);
  expect(screen.queryByText(/up until/)).toBeNull();
});

// BeeverForge/beeverforge-panel#228. A service opens only at a web address; any other is said.
it.each(["javascript:alert(1)", "data:text/html,x", "//evil.example/"])("links no service at %s, says why, and offers no Try it", async (url) => {
  fixture.data = {
    state: "live", live: true, starting: "", headline: "The change is running",
    services: [{ name: "web", url, from_change: true }],
  };
  const { container } = render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByText("its address could not be read, so it cannot be opened from here")).toBeTruthy();
  expect(container.querySelectorAll("a")).toHaveLength(0);
});

it("tries the first service of the change that has a web address", async () => {
  fixture.data = {
    state: "live", live: true, starting: "", headline: "The change is running",
    services: [
      { name: "db", url: "https://db.preview.example/", from_change: false },
      { name: "bad", url: "javascript:alert(1)", from_change: true },
      { name: "web", url: "https://web.preview.example/", from_change: true },
    ],
  };
  render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect((await screen.findByRole("link", { name: "Try it" })).getAttribute("href")).toBe("https://web.preview.example/");
  expect(screen.getByRole("link", { name: "web.preview.example/" })).toBeTruthy();
});

it("shows no up-until line when a preview is not live", async () => {
  fixture.data = {
    state: "ended", live: false, starting: "", headline: "The preview ended",
    expires_at: fixture.now / 1000 + 3600, can_start: true,
  };
  render(<QueryClientProvider client={client}><Preview project="p" unit="1" /></QueryClientProvider>);
  expect(await screen.findByText("The preview ended")).toBeTruthy();
  expect(screen.queryByText(/up until/)).toBeNull();
});

// BeeverForge/beeverforge-panel#92. Everything else a preview's read says (`api/app.py::preview_link`
// at contract/core-ref) is drawn when it is there, in the server's words, and the change's own shape
// is allowed only where the server offers it, after a person confirms the digest it allows.
describe("what the preview says beside whether it is up", () => {
  const LIVE: PreviewRead = {
    unit: "12", state: "live", live: true, headline: "The change is running",
    started_at: fixture.now / 1000 - 120, expires_at: fixture.now / 1000 + 3600,
    services: [{ name: "web", url: "https://web.preview.example/", from_change: true, health: "healthy" }],
  };
  const show = (data: PreviewRead, unit = "12") => {
    fixture.data = data;
    render(<QueryClientProvider client={client}><Preview project="acme" unit={unit} /></QueryClientProvider>);
    return screen.findByRole("heading", { name: "Preview" });
  };

  it("names each warning by its kind, with the server's sentence", async () => {
    await show({
      ...LIVE,
      stale: ["the pull request moved to a newer head after it was built"],
      missing: ["`billing` runs its current version — #13 has no pull request"],
      base_moved: { "acme/web": "branched from 1a2b3c4, now 5d6e7f8" },
      notes: ["`worker` runs only under a profile (jobs); a preview runs none."],
    });
    const list = screen.getByRole("list", { name: "What to know before trying it" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((li) => li.getAttribute("data-warn"))).toEqual(["stale", "missing", "base-moved", "note"]);
    expect(rows.map((li) => li.querySelector("b")?.textContent)).toEqual(["Stale", "Missing", "Base moved", "Note"]);
    expect(rows.map((li) => li.querySelector("span")?.textContent?.trim())).toEqual([
      "the pull request moved to a newer head after it was built",
      "billing runs its current version — #13 has no pull request",
      "acme/web branched from 1a2b3c4, now 5d6e7f8",
      "worker runs only under a profile (jobs); a preview runs none.",
    ]);
    // A name in backticks is code, never punctuation on the screen.
    expect(rows[1]!.querySelector("code")?.textContent).toBe("billing");
  });

  it("draws no warnings when there are none", async () => {
    await show({ ...LIVE, stale: [], missing: [], base_moved: {}, notes: [] });
    expect(screen.queryByRole("list", { name: "What to know before trying it" })).toBeNull();
  });

  it("says which image each service runs", async () => {
    await show({ ...LIVE, images: { web: "ghcr.io/acme/web@sha256:9f86d081884c", postgres: "postgres:16" } });
    // The list is the one its visible name labels.
    const name = screen.getByText("Images");
    const images = document.querySelector(`[aria-labelledby="${name.id}"]`)!;
    expect(images.tagName).toBe("DL");
    const rows = [...images.querySelectorAll("div")].map((d) => [d.querySelector("dt")?.textContent, d.querySelector("dd code")?.textContent]);
    expect(rows).toEqual([["web", "ghcr.io/acme/web@sha256:9f86d081884c"], ["postgres", "postgres:16"]]);
  });

  it.each([
    ["up", { ...LIVE }],
    ["starting", { ...LIVE, state: "starting", live: false, services: [] }],
  ])("says who started it while it is %s", async (_, data) => {
    await show({ ...data, who: "started on its own when the pull request opened", started_by: "beeverforge" });
    expect(screen.getByText("Started on its own when the pull request opened")).toBeTruthy();
    // `who` already says `started_by` in the project's words: the name is not said twice.
    expect(screen.queryByText(/beeverforge/)).toBeNull();
  });

  it("does not say who started a preview that has ended", async () => {
    await show({ ...LIVE, state: "ended", live: false, services: [], who: "started by ana" });
    expect(screen.queryByText(/started by ana/i)).toBeNull();
  });

  it("says where the logs are and the command that reads them, for the unit the server previews", async () => {
    // A card of a requirement is previewed as the requirement: the server names the unit.
    await show({ ...LIVE, unit: "req0042", log_dir: "/srv/previews/acme/req0042/logs" }, "12");
    const logs = screen.getByText(/Its logs are kept in/).closest("p")!;
    expect([...logs.querySelectorAll("code")].map((c) => c.textContent)).toEqual(["/srv/previews/acme/req0042/logs", "beeverforge preview logs acme req0042"]);
  });

  it("links what would make the change previewable", async () => {
    await show({ ...LIVE, live: false, state: "", services: [], proposal_url: "https://forge.example/acme/web/pull/40" });
    const link = screen.getByRole("link", { name: "What would make this previewable" });
    expect(link.getAttribute("href")).toBe("https://forge.example/acme/web/pull/40");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "//evil.example/pull/40", "/p/acme/pr/40"])("says a proposal at %s, and never links it", async (url) => {
    // It is a pull request on the forge, so only a web address is followed (#228).
    await show({ ...LIVE, live: false, state: "", services: [], proposal_url: url });
    expect(screen.queryByRole("link", { name: "What would make this previewable" })).toBeNull();
    expect(screen.getByText(/proposed at an address that could not be read, so it cannot be opened from here/)).toBeTruthy();
  });

  it("says a read that failed, by its reason, rather than nothing", async () => {
    fixture.refusal = "the preview records could not be read (disk full)";
    fixture.data = LIVE;
    render(<QueryClientProvider client={client}><Preview project="acme" unit="12" /></QueryClientProvider>);
    expect(await screen.findByText("The preview could not be read — the preview records could not be read (disk full)")).toBeTruthy();
  });
});

describe("the change's own shape", () => {
  const DIGEST = "3f2a9c81d0e4";
  const BASE: PreviewRead = {
    unit: "12", state: "live", live: true, headline: "The change is running",
    services: [{ name: "web", url: "https://web.preview.example/", from_change: true, health: "healthy" }],
    own_shape: DIGEST, shape_from: "base",
  };
  const show = (data: PreviewRead) => {
    fixture.data = data;
    render(<QueryClientProvider client={client}><Preview project="acme" unit="12" /></QueryClientProvider>);
    return screen.findByRole("heading", { name: "Preview" });
  };
  const shapeLine = () => screen.getByText(/^Shape:/).closest("p")!.textContent;

  it("is not offered when the server does not offer it, and the base's shape is said to be the one that ran", async () => {
    await show({ ...BASE, can_allow_shape: false });
    expect(shapeLine()).toBe(`Shape: the base's, though this change edits it (${DIGEST}).`);
    expect(screen.queryByRole("button", { name: "Run this change's own shape" })).toBeNull();
  });

  it("says nothing of a shape when the change does not edit it", async () => {
    await show({ ...BASE, own_shape: "", can_allow_shape: false });
    expect(screen.queryByText(/^Shape:/)).toBeNull();
  });

  it("says the change's own shape ran once it did", async () => {
    await show({ ...BASE, shape_from: "change", can_allow_shape: false });
    expect(shapeLine()).toBe(`Shape: this change's own (${DIGEST}).`);
    expect(screen.queryByRole("button", { name: "Run this change's own shape" })).toBeNull();
  });

  it("asks with the digest before it allows it, and allows it only once confirmed", async () => {
    const http = await import("../../api/http");
    const post = vi.spyOn(http, "post").mockResolvedValue({ ok: true, code: "", state: "starting", message: "ana allowed this pull request's own preview shape", data: {} } as never);
    try {
      await show({ ...BASE, can_allow_shape: true });
      fireEvent.click(screen.getByRole("button", { name: "Run this change's own shape" }));
      const dialog = await screen.findByRole("dialog", { name: "Run this change's own shape?" });
      expect(dialog.textContent).toContain(`at shape ${DIGEST}`);
      expect(post).not.toHaveBeenCalled();

      // Cancelling sends nothing.
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(post).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Run this change's own shape" }));
      const run = within(await screen.findByRole("dialog")).getByRole("button", { name: `Run shape ${DIGEST}` });
      // The digest is read again first; until then the button cannot be pressed.
      await waitFor(() => expect((run as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(run);
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      // The catalogued row, by its route, with no body: the core reads the digest from the record.
      expect(post.mock.calls[0]).toEqual(["/api/preview/acme/12/own_shape"]);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    } finally {
      post.mockRestore();
    }
  });

  // The Opus review of #287: a preview that is up is not read again, and a start since the last
  // read records another digest. The core allows the one on the record, so that is the one named.
  it("names the digest the server holds when it asks, not the one it read before", async () => {
    await show({ ...BASE, can_allow_shape: true });
    const NEWER = "77c0ffee1234";
    fixture.data = { ...BASE, can_allow_shape: true, own_shape: NEWER };
    let answer = () => {};
    fixture.held = new Promise<void>((resolve) => (answer = resolve));
    fireEvent.click(screen.getByRole("button", { name: "Run this change's own shape" }));
    const dialog = await screen.findByRole("dialog", { name: "Run this change's own shape?" });
    // While the read is out, the digest read before cannot be allowed.
    expect((within(dialog).getByRole("button", { name: `Run shape ${DIGEST}` }) as HTMLButtonElement).disabled).toBe(true);
    answer();
    await waitFor(() => expect((within(dialog).getByRole("button", { name: `Run shape ${NEWER}` }) as HTMLButtonElement).disabled).toBe(false));
    expect(dialog.textContent).toContain(`at shape ${NEWER}`);
    expect(dialog.textContent).not.toContain(DIGEST);
  });

  // The second Opus review of #287: a read that fails keeps the data it had, so the earlier digest
  // would be offered as if it had been confirmed. The failure is said, and nothing is allowed.
  it("says a re-read that failed, and allows nothing from it", async () => {
    const http = await import("../../api/http");
    const post = vi.spyOn(http, "post").mockResolvedValue({ ok: true, code: "", state: "starting", message: "", data: {} } as never);
    try {
      await show({ ...BASE, can_allow_shape: true });
      fixture.refusal = "the preview records could not be read (disk full)";
      fireEvent.click(screen.getByRole("button", { name: "Run this change's own shape" }));
      const dialog = await screen.findByRole("dialog", { name: "Run this change's own shape?" });
      expect(await within(dialog).findByText(/The shape could not be read again, so it cannot be allowed from here now — the preview records could not be read \(disk full\)/)).toBeTruthy();
      const run = within(dialog).getByRole("button", { name: `Run shape ${DIGEST}` }) as HTMLButtonElement;
      expect(run.disabled).toBe(true);
      fireEvent.click(run);
      expect(post).not.toHaveBeenCalled();

      // Asked again once the read answers, it is offered as before.
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      fixture.refusal = "";
      fireEvent.click(screen.getByRole("button", { name: "Run this change's own shape" }));
      const again = await screen.findByRole("dialog", { name: "Run this change's own shape?" });
      await waitFor(() => expect((within(again).getByRole("button", { name: `Run shape ${DIGEST}` }) as HTMLButtonElement).disabled).toBe(false));
      expect(within(again).queryByText(/could not be read again/)).toBeNull();
    } finally {
      post.mockRestore();
    }
  });

  it("closes the question when the server no longer offers it", async () => {
    await show({ ...BASE, can_allow_shape: true });
    // Somebody allowed it in the meantime: it runs the change's own shape now.
    fixture.data = { ...BASE, shape_from: "change", can_allow_shape: false };
    fireEvent.click(screen.getByRole("button", { name: "Run this change's own shape" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(shapeLine()).toBe(`Shape: this change's own (${DIGEST}).`);
  });
});
