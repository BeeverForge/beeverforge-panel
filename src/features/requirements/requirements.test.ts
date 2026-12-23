// BeeverForge/beeverforge-panel#224. What the requirements page's address may say, and which
// requirements a narrowing keeps.
import { describe, expect, it } from "vitest";
import { isArchived, reqName, requirementsSearch, shows, type Requirement } from "./requirements";

const r = (x: Partial<Requirement>): Requirement => ({ number: 7, title: "Weekly export", status: "accepted", asked_by: "ana", superseded_by: null, dropped_reason: "", ...x });
const all = { archived: false, state: "", by: "", text: "" };

describe("the page's address", () => {
  it("keeps what it can read and drops the rest", () => {
    expect(requirementsSearch({ view: "archived", state: "accepted", by: "ana", q: "export", open: 7 })).toEqual({ view: "archived", state: "accepted", by: "ana", q: "export", open: 7 });
    expect(requirementsSearch({ view: "everything", state: "", open: "seven" })).toEqual({ view: undefined, state: undefined, by: undefined, q: undefined, open: undefined });
    expect(requirementsSearch({ open: -2 }).open).toBeUndefined();
    expect(requirementsSearch({ open: 2.5 }).open).toBeUndefined();
    // a name made of digits, read back from the address as a number, is still the name
    expect(requirementsSearch({ by: 1234 }).by).toBe("1234");
  });
});

describe("a requirement", () => {
  it("is named as the core names it", () => {
    expect(reqName(7)).toBe("REQ-0007");
    expect(reqName(12345)).toBe("REQ-12345");
  });

  it("is archived when the server says it is no longer live, whatever its status word", () => {
    expect(isArchived(r({ live: false, status: "superseded", superseded_by: 9 }))).toBe(true);
    expect(isArchived(r({ live: true, status: "proposed" }))).toBe(false);
    // the verdict is the server's: a status this page never heard of is archived by it, and one that
    // reads as over is not
    expect(isArchived(r({ live: false, status: "retired" }))).toBe(true);
    expect(isArchived(r({ live: true, status: "dropped" }))).toBe(false);
  });
});

describe("a narrowing", () => {
  it("keeps a requirement holding every word typed, in any case, in its name, title, requester or reason", () => {
    expect(shows(r({}), { ...all, text: "WEEKLY req-0007" })).toBe(true);
    expect(shows(r({}), { ...all, text: "weekly import" })).toBe(false);
    expect(shows(r({ live: false, dropped_reason: "the client left" }), { ...all, archived: true, text: "client" })).toBe(true);
    expect(shows(r({}), { ...all, text: "ana" })).toBe(true);
  });

  it("keeps a requirement nobody recorded asking for under the writers' own word", () => {
    expect(shows(r({ asked_by: "unrecorded" }), { ...all, by: "unrecorded" })).toBe(true);
    expect(shows(r({ asked_by: undefined }), { ...all, by: "unrecorded" })).toBe(true);
    expect(shows(r({ asked_by: "ana" }), { ...all, by: "unrecorded" })).toBe(false);
  });

  it("keeps each half to itself", () => {
    expect(shows(r({ live: false }), all)).toBe(false);
    expect(shows(r({}), { ...all, archived: true })).toBe(false);
  });
});
