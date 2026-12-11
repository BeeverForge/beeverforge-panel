// @vitest-environment node
// BeeverForge/beeverforge-panel#14: the panel calls only the routes of the core's contract, as the
// core's `tests/test_the_front_end_api_is_a_contract.py` held `panel.html` to ("nothing in it is
// private to the core"). Read from the source's own strings, against `contract/openapi.json`.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SOCKETS, called, contractRoutes, reaches } from "./contract-routes.ts";
import { screens } from "./one-language.ts";

const openapi = JSON.parse(readFileSync("contract/openapi.json", "utf8")) as { paths: Record<string, unknown> };
const routes = contractRoutes(openapi);
const sources = screens().map((path) => ({ path, source: readFileSync(path, "utf8") }));
const writes = sources.flatMap(({ path, source }) => called(path, source).map((c) => ({ ...c, path })));
const outside = (source: string) =>
  called("src/x.ts", source)
    .filter((c) => !routes.some((route) => reaches(c.segments, route)))
    .map((c) => c.written);

describe("the panel's addresses", () => {
  it("are what the check reads: the reads, the actions, both event streams and both sockets", () => {
    const written = writes.map((c) => c.written);
    for (const address of ["/api/v1/floor", "/api/v1/vocabulary", "/api/act/{}", "/api/temporal/stream", "/api/jobs/{}/{}/stream", ...SOCKETS]) {
      expect(written, address).toContain(address);
    }
    expect(writes.length).toBeGreaterThan(30);
  });

  it("are each a route of the contract", () => {
    const offenders = writes.filter((c) => !routes.some((route) => reaches(c.segments, route))).map((c) => `${c.path}:${c.line} ${c.written}`);
    expect(offenders, "an address the contract does not list: a route it forgot, or one the panel reaches past it").toEqual([]);
  });

  it("name each socket the check lets in, and the contract describes neither", () => {
    // A socket listed here and no longer called, or described by a later contract, is not ours to keep.
    for (const socket of SOCKETS) {
      expect(writes.map((c) => c.written), socket).toContain(socket);
      expect(Object.keys(openapi.paths), socket).not.toContain(socket);
    }
  });
});

describe("the check", () => {
  it.each([
    ["a route the contract does not have", `get("/api/v1/flor")`, ["/api/v1/flor"]],
    ["a segment past a route", "get(`/api/v1/floor/${p}/more`)", ["/api/v1/floor/{}/more"]],
    ["a route one segment short", "post(`/api/temporal/act/${p}`)", ["/api/temporal/act/{}"]],
    ["a fixed segment the code fills only part of", "get(`/api/v1/flo${p}or`)", ["/api/v1/flo{}or"]],
    ["a segment past a route, added to a string", `get("/api/v1/whoami/" + id)`, ["/api/v1/whoami/{}"]],
    ["a route misspelt, added to", `get("/api/v1/flor" + query)`, ["/api/v1/flor{}"]],
  ])("refuses %s", (_name, source, said) => {
    expect(outside(source)).toEqual(said);
  });

  it.each([
    ["a route as written", `get("/api/v1/floor")`],
    ["a filled segment in a parameter's place", "get(`/api/v1/floor/${seg(p)}`)"],
    ["a filled segment in a fixed one's place", "post(`/api/preview/${p}/${u}/${verb}`)"],
    ["a query", "get(`/api/v1/address?${params}`)"],
    ["a query appended in a filled part", "get(`/api/v1/metrics${p ? `?project=${p}` : \"\"}`)"],
    ["a parameter added to a string", `get("/api/v1/floor/" + name)`],
    ["a comment", "// get(\"/api/v1/flor\")\nconst a = 1;"],
    ["a socket", `new WebSocket(new URL("/api/stream", location.href))`],
    ["an address that is not the API's", `fetch("/assets/x.js")`],
  ])("allows %s", (_name, source) => {
    expect(outside(source)).toEqual([]);
  });
});
