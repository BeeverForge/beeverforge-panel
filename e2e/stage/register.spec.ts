// BeeverForge/beeverforge-panel#63. The New production line form against the real core: every
// reading is the core's `/api/v1/address`, and a registration is answered by its `POST /api/projects`.
import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { seriousViolations } from "../a11y";
import { asViewer, VIEWERS_CORE } from "../viewer";

async function openForm(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "New production line" }).click();
  return page.getByRole("dialog", { name: "New production line" });
}

// BeeverForge/beeverforge-panel#332. The floor offers this form by what the core says of the act behind it,
// asked with no project, to an administrator and to a person who may only read; and the core does what it said.
interface Answer {
  project: null;
  actions: Record<string, { allowed: boolean; why?: string }>;
}
const answerOfNoProject = (page: Page) => page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/may" && !new URL(r.url()).search);

test("an administrator is offered a new line, for the core says they may register one", async ({ page }) => {
  const answer = answerOfNoProject(page);
  await page.goto("/");
  const { project, actions } = (await (await answer).json()) as Answer;
  expect([project, actions.project_add]).toEqual([null, { allowed: true }]);
  await expect(page.getByRole("button", { name: "New production line" })).toBeVisible();
});

test("a person who may only read is offered none, and is refused one with the sentence the floor was told", async ({ page }) => {
  await asViewer(page);
  // With no line listed, the floor says why there is none to register: the core lists its lines to everybody.
  let lines = true;
  await page.route("**/api/v1/projects", (route) => (lines ? route.fallback() : route.fulfill({ json: [] })));
  const answer = answerOfNoProject(page);
  await page.goto("/");
  const { why } = ((await (await answer).json()) as Answer).actions.project_add!;
  expect(why).toMatch(/project_add/);
  await expect(page.getByRole("heading", { name: "Recently finished" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New production line" })).toHaveCount(0);

  lines = false;
  await page.reload();
  await expect(page.getByText(`This identity may not register one: ${why}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "New production line" })).toHaveCount(0);
  expect(await seriousViolations(page)).toEqual([]);

  // Sent with their session as the form would send it, in the header (`authHeaders` in src/api/http.ts).
  const session = (await page.context().cookies(VIEWERS_CORE)).find((cookie) => cookie.name === "beeverforge_token")!.value;
  const refused = await page.request.post(`${VIEWERS_CORE}/api/projects`, { headers: { authorization: `Bearer ${session}` }, data: { name: "never-registered", repo_path: "/srv/nowhere/never-registered" } });
  expect([refused.status(), ((await refused.json()) as { detail: string }).detail]).toEqual([403, why]);
});

// A core older than that answer leaves the row out of it, and the floor goes by who the person is.
for (const [who, offered] of [
  ["an administrator", 1],
  ["a person who may only read", 0],
] as const)
  test(`on a core that leaves the row out, ${who} is offered ${offered ? "a new line" : "none"} as before`, async ({ page }) => {
    if (!offered) await asViewer(page);
    await page.route(
      (url) => url.pathname === "/api/v1/may" && !url.search,
      async (route) => {
        const said = (await (await page.request.get(`${offered ? "" : VIEWERS_CORE}/api/v1/may`)).json()) as Answer;
        for (const row of ["project_add", "project_init", "product_start"]) delete said.actions[row];
        await route.fulfill({ json: said });
      },
    );
    const answer = answerOfNoProject(page);
    await page.goto("/");
    expect(((await (await answer).json()) as Answer).actions).not.toHaveProperty("project_add");
    await expect(page.getByRole("heading", { name: "Recently finished" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Pickup for harbour-ledger", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "New production line" })).toHaveCount(offered);
  });

test("the server reads each address, and a refusal is said before Register can be pressed", async ({ page }) => {
  const form = await openForm(page);
  const said = form.getByRole("status");
  const where = form.getByLabel(/^Where the code is/);
  await form.getByLabel("Name").fill("reading-only");

  await where.fill("https://gitlab.com/acme/ledger.git");
  await expect(said).toContainText("It would be refused: gitlab.com is not a forge this build implements");
  await expect(form.getByRole("button", { name: "Register it" })).toBeDisabled();

  await where.fill("https://github.com/acme/ledger.git");
  await expect(said).toHaveText(/^Read as github: on a host/);
  await expect(form.getByLabel("Repository (owner/name)")).toBeVisible();
  await expect(form.getByRole("button", { name: "Register it" })).toBeEnabled();
  expect(await seriousViolations(page)).toEqual([]);

  await where.fill("https://dev.azure.com/acme/ledger/_git/ledger");
  await expect(said).toHaveText(/^Read as azure_devops: on a host/);

  await where.fill("/srv/code/ledger");
  await expect(said).toHaveText(/^Read as local: a checkout on the machine the factory runs on/);
  await expect(form.getByLabel("Repository (owner/name)")).toHaveCount(0);
  await form.getByRole("button", { name: "This checkout is of a hosted repository" }).click();
  await form.getByLabel("Repository (owner/name)").fill("acme/ledger");
  await expect(said).toHaveText(/^Read as github: on a host/);
});

// No repository is at the path given, so the core registers the project and says which step is left.
// The project is removed again, whatever the test came to.
test("a project registered but not set up says so in the server's words", async ({ page }) => {
  const name = "panel-e2e-registered";
  try {
    const form = await openForm(page);
    await form.getByLabel("Name").fill(name);
    await form.getByLabel(/^Where the code is/).fill(`/srv/nowhere/${name}`);
    await expect(form.getByRole("status")).toHaveText(/^Read as local/);
    await form.getByRole("button", { name: "Register it" }).click();

    const toast = page.getByRole("region", { name: "Notifications" }).getByRole("listitem").filter({ hasText: `${name} is registered, not set up` });
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(`beeverforge project init ${name}`);
    await expect(page.getByRole("region", { name: "Production lines" }).getByRole("link", { name, exact: true })).toBeVisible();
  } finally {
    await page.request.post("/api/act/project_remove", { data: { params: { project: name } } });
  }
});
