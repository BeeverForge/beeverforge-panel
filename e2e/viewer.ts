// A person the core lets read and lets change nothing (BeeverForge/beeverforge-panel#330). The stage's
// core asks for no sign-in, so whoever opens the panel is an administrator there. Its second one, over
// the same projects and board, knows one person, `vera`, a `viewer` (`start_the_viewers_core` in
// scripts/stage.bash). What a page is told and refused as them is that core's own answer.
import { expect, type Page } from "@playwright/test";

const CORE = `http://127.0.0.1:${process.env.STAGE_VIEWER_PORT ?? 18788}`;

/** Signs the page's browser in as the stage's viewer, by the core's own login, and has every request of
 *  the page answered by the core that knows them. Call it before the page is opened.
 *
 *  A test that answers one of the reads itself passes the rest on with `route.fallback()`:
 *  `route.continue()` would ask the first core, where nobody signs in and everybody may do everything. */
export async function asViewer(page: Page) {
  // The browser's own cookies, which a cookie's host keeps and its port does not: the session this
  // answers with is the page's as well, on the panel's port.
  const signedIn = await page.request.post(`${CORE}/auth/login`, { form: { id: "vera", password: "test-password" }, maxRedirects: 0 });
  expect(signedIn.status(), `the stage's viewer signs in at ${CORE}`).toBe(303);
  await page.route(
    (url) => /^\/(api|auth)\//.test(url.pathname),
    (route) => {
      const { pathname, search } = new URL(route.request().url());
      return route.continue({ url: CORE + pathname + search });
    },
  );
  // A socket cannot be sent to another address, and the first core would take it as an administrator's.
  await page.routeWebSocket(/\/api\//, (ws) => ws.close());
}
