import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refusal, adoptStoredToken, onAuth, request, token } from "./http";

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

  // The API compares the cookie's value as it arrives, and decodes nothing.
  it.each(["ab+cd/ef==", "a:b@c!d&e", "it's(1)*~"])("writes %s as it is, and reads it back", (value) => {
    localStorage.setItem("beeverforge_token", value);
    adoptStoredToken();
    expect(cookies()).toBe(`beeverforge_token=${value}`);
    expect(token()).toBe(value);
  });

  it.each(["50%25off", "semi;colon", "comma,x", "sp ace", 'q"uote', "back\\slash", "ação"])("still encodes %s, which no cookie holds as it is, and reads it back", (value) => {
    localStorage.setItem("beeverforge_token", value);
    adoptStoredToken();
    expect(cookies()).toBe(`beeverforge_token=${encodeURIComponent(value)}`);
    localStorage.clear();
    expect(token()).toBe(value);
  });

  it("writes again a cookie an older page wrote encoded, and never one that holds another credential", () => {
    localStorage.setItem("beeverforge_token", "ab+cd/ef==");
    document.cookie = `beeverforge_token=${encodeURIComponent("ab+cd/ef==")}; path=/`;
    adoptStoredToken();
    expect(cookies()).toBe("beeverforge_token=ab+cd/ef==");
    document.cookie = `beeverforge_token=${encodeURIComponent("of+another")}; path=/`;
    adoptStoredToken();
    expect(cookies()).toBe(`beeverforge_token=${encodeURIComponent("of+another")}`);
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

// The core's tests/test_a_refusal_is_not_an_answer.py, its first section (#14): the one door to the
// API never hands a refusal over as the payload. A caller that drew `body.detail` as data drew the
// server's "no" as a floor, a board or a list.
describe("a refusal", () => {
  const answering = (status: number, body: unknown) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })));

  it.each([400, 403, 404, 409, 422, 500, 503])("%i rejects, carrying the server's sentence, its status and its body", async (status) => {
    answering(status, { detail: "this credential is scoped to product" });
    const got = await request("/api/x").catch((e: unknown) => e);
    expect(got).toBeInstanceOf(Refusal);
    expect(got).toMatchObject({ message: "this credential is scoped to product", status, body: { detail: "this credential is scoped to product" } });
  });

  it.each([[], { field: "title" }, "", "  "])("uses the message when detail is not a sentence (%j)", async (detail) => {
    const body = { detail, message: "Choose a shorter title" };
    answering(422, body);
    await expect(request("/api/x")).rejects.toMatchObject({ message: body.message, spoke: true, status: 422, body });
  });

  it("prefers a detail sentence over the message", async () => {
    answering(409, { detail: "Reload the card", message: "Conflict" });
    await expect(request("/api/x")).rejects.toMatchObject({ message: "Reload the card", spoke: true });
  });

  it.each([{ detail: "  " }, { detail: "  ", message: " " }])("falls back to the status for %j", async (body) => {
    answering(422, body);
    await expect(request("/api/x")).rejects.toMatchObject({ message: "the API answered 422", spoke: false, status: 422, body });
  });

  it("whose body is not a sentence still says its status", async () => {
    answering(418, ["not", "a", "sentence"]);
    await expect(request("/api/x")).rejects.toMatchObject({ message: "the API answered 418", status: 418 });
  });

  it("is never the answer, while a 2xx still is", async () => {
    answering(200, { word: "Armed" });
    await expect(request("/api/x")).resolves.toEqual({ word: "Armed" });
  });
});