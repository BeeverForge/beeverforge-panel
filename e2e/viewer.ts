// People the core does not let do everything (BeeverForge/beeverforge-panel#330). The stage's core asks for
// no sign-in, so whoever opens the panel is an administrator there. Its second one, over the same projects
// and board, knows three (`start_the_viewers_core` in scripts/stage.bash): `vera`, a `viewer`; `otto`, a
// `viewer` who also operates quarry-api; and `rita`, a `requester`, whose credential is so for the product area
// alone. What a page is told and refused as them is that core's own answer.
import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";

/** The core that knows them. */
export const VIEWERS_CORE = `http://127.0.0.1:${process.env.STAGE_VIEWER_PORT ?? 18788}`;

/** Signs the page's browser in as `id`, by the core's own login, and has every request of the page
 *  answered by the core that knows them. Call it before the page is opened.
 *
 *  A test that answers one of the reads itself passes the rest on with `route.fallback()`:
 *  `route.continue()` would ask the first core, where nobody signs in and everybody may do everything. */
async function as(page: Page, id: string) {
  // The browser's own cookies, which a cookie's host keeps and its port does not: the session this
  // answers with is the page's as well, on the panel's port.
  const signedIn = await page.request.post(`${VIEWERS_CORE}/auth/login`, { form: { id, password: "test-password" }, maxRedirects: 0 });
  expect(signedIn.status(), `${id} signs in at ${VIEWERS_CORE}`).toBe(303);
  await ofTheirCore(page);
}

/** Has every request of the page answered by the core that knows them: what `as` does for its own page, for
 *  another page of the browser it signed in. */
export async function ofTheirCore(page: Page) {
  await page.route(
    (url) => /^\/(api|auth)\//.test(url.pathname),
    (route) => {
      const { pathname, search } = new URL(route.request().url());
      return route.continue({ url: VIEWERS_CORE + pathname + search });
    },
  );
  // A socket cannot be sent to another address, and the first core would take it as an administrator's.
  await page.routeWebSocket(/\/api\//, (ws) => ws.close());
}

/** The person who may only read. */
export const asViewer = (page: Page) => as(page, "vera");

/** The person whose credential is for the product area alone: its rooms, and a board to read. */
export const asRequester = (page: Page) => as(page, "rita");

/** Ends the session of whoever `asViewer` or its like signed in: that core knows it no more. The page is left
 *  first: one still open is told so and asks to sign in. */
export async function signOut(page: Page) {
  await page.goto("about:blank");
  await page.request.get(`${VIEWERS_CORE}/auth/logout`);
  const after = await page.request.get(`${VIEWERS_CORE}/api/v1/whoami`);
  expect(after.status(), "the core still knows the session").toBe(401);
}

/** The person who operates quarry-api, until `operatorRole("take")`. */
export const asOperator = (page: Page) => as(page, "otto");

/** Takes `otto`'s role on quarry-api away, or gives it back, while the core serves. By the stage's own
 *  script, which writes it as the host's owner does: the page is told nothing of it. */
export const operatorRole = (verb: "give" | "take") => void execFileSync("bash", ["scripts/stage.bash", "role", verb], { stdio: ["ignore", "pipe", "pipe"] });
