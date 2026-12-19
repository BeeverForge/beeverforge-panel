// The `test` every browser spec imports (scripts/e2e-routes.test.ts holds them to it). A route
// handler that is still running when its test ends (a `route.fetch()` mid-read: a click moves the
// window's focus and the page reads again) fails the test with "Test ended", which is not what the
// test is about (#427, #428). Here the handlers are let go after the test's own steps, on every page
// of its context, so an error they meet while the test runs still fails it.
import { expect, test as base } from "@playwright/test";

export const test = base.extend({
  // `provide`, not `use`: `use` reads as a React hook to the linter.
  context: async ({ context }, provide) => {
    await provide(context);
    await Promise.all(context.pages().map((page) => page.unrouteAll({ behavior: "ignoreErrors" })));
    await context.unrouteAll({ behavior: "ignoreErrors" });
  },
});

export { expect };
