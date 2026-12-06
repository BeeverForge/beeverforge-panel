import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adoptStoredToken, onAuth, request, token } from "./http";

const cookies = () => document.cookie;

function wipe() {
  localStorage.clear();
  document.cookie = "beeverforge_token=; path=/; max-age=0";
}

beforeEach(wipe);
afterEach(() => {
  wipe();
  vi.unstubAllGlobals();
});

describe("adoptStoredToken", () => {
  it("writes a stored token to the cookie when there is no cookie", () => {
    localStorage.setItem("beeverforge_token", "s3cret");
    adoptStoredToken();
    expect(cookies()).toContain("beeverforge_token=s3cret");
    expect(token()).toBe("s3cret");
  });

  it("leaves an existing cookie alone", () => {
    document.cookie = "beeverforge_token=fromcookie; path=/";
    localStorage.setItem("beeverforge_token", "stored");
    adoptStoredToken();
    expect(token()).toBe("fromcookie");
  });

  it("does nothing when nothing is stored", () => {
    adoptStoredToken();
    expect(cookies()).not.toContain("beeverforge_token");
  });
});

describe("a 401 that names a login page", () => {
  it("drops the stored token and the cookie before telling listeners", async () => {
    localStorage.setItem("beeverforge_token", "old");
    adoptStoredToken();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ detail: "no", login: "/auth/login" }), { status: 401 })),
    );
    let seenStored: string | null = "unset";
    const off = onAuth(() => {
      seenStored = localStorage.getItem("beeverforge_token");
    });
    await expect(request("/api/x")).rejects.toThrow();
    off();
    expect(seenStored).toBeNull();
    expect(localStorage.getItem("beeverforge_token")).toBeNull();
    expect(cookies()).not.toContain("beeverforge_token=old");
  });

  it("keeps the token when the 401 names no login page (the form asks again)", async () => {
    localStorage.setItem("beeverforge_token", "old");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "no" }), { status: 401 })));
    await expect(request("/api/x")).rejects.toThrow();
    expect(localStorage.getItem("beeverforge_token")).toBe("old");
  });
});
