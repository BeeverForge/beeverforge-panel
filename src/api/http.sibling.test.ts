// @vitest-environment jsdom
// @vitest-environment-options {"url": "http://panel.example.test/"}
// BeeverForge/beeverforge-panel#13. Over plain http the cookie cannot carry the `__Host-` prefix, so
// a sibling host (a preview runs code nobody reviewed yet) can set one of the same name for the
// parent domain, and it arrives beside the panel's own. The page cannot tell which is which: two is
// read as none, as on the core's page, and nothing is sent.
import { afterEach, expect, it } from "vitest";
import { authHeaders, setToken, token } from "./http";

afterEach(() => {
  document.cookie = "beeverforge_token=; path=/; max-age=0";
  document.cookie = "beeverforge_token=; path=/; max-age=0; Domain=example.test";
  localStorage.clear();
});

it("reads two credential cookies as none, and sends neither", () => {
  setToken("mine");
  localStorage.clear();
  expect(token()).toBe("mine");
  document.cookie = "beeverforge_token=theirs; path=/; Domain=example.test";
  expect(document.cookie.match(/beeverforge_token=/g)).toHaveLength(2);
  expect(token()).toBe("");
  expect(authHeaders()).toEqual({});
});
