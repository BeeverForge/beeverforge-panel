// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://panel.example.test/"}
// BeeverForge/beeverforge-panel#13. Over TLS the credential cookie is `__Host-beeverforge_token`, as
// on the core's page. A browser takes a `__Host-` cookie only with Secure, Path=/ and no Domain, the
// one that deletes it included, so no sibling host can plant one. jsdom's cookie jar holds the same
// rules, so these read the cookie a browser would keep.
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearToken, onAuth, request, setToken, token } from "./http";

const names = () => document.cookie.split(";").map((c) => c.trim().split("=")[0]).filter(Boolean);

afterEach(() => {
  clearToken();
  vi.unstubAllGlobals();
});

describe("the credential over TLS", () => {
  it("is written as __Host-beeverforge_token, and as no other cookie", () => {
    setToken("s3cret");
    expect(names()).toEqual(["__Host-beeverforge_token"]);
    expect(token()).toBe("s3cret");
  });

  it("is dropped, cookie and all, when a 401 names a sign-in page", async () => {
    setToken("old");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "no", login: "/auth/login" }), { status: 401 })));
    const off = onAuth(() => {});
    await expect(request("/api/x")).rejects.toThrow();
    off();
    expect(names()).toEqual([]);
    expect(token()).toBe("");
  });

  it("cannot be planted by a sibling host", () => {
    setToken("mine");
    document.cookie = "__Host-beeverforge_token=theirs; path=/; Secure; Domain=example.test";
    expect(token()).toBe("mine");
  });
});
