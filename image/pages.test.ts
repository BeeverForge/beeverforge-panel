// @vitest-environment jsdom
// The page at every address, and the files it is made of (BeeverForge/beeverforge-panel#8).
import { afterAll, describe, expect, inject, it } from "vitest";
import { router } from "../src/app/router";
import { ask, docker } from "./docker.ts";

const port = inject("port");
const PAGE = '<div id="root"></div>';
const YEAR = "public, max-age=31536000, immutable";

/** The routes the panel's router answers, as addresses: what a person can bookmark or reload. */
const routes = [...new Set(Object.values(router.routesById).map((route) => (route as { fullPath: string }).fullPath))];
const address = (route: string) => route.replace("$project", "tidepool-mobile").replace("$issue", "12").replace("$ref", "12");

/** The addresses the core's old page answered, which people have kept: the core serves none of them since its v0.4.1. */
const THE_CORES = [
  "/",
  "/p/acme",
  "/p/acme/board",
  "/p/acme/card/12",
  "/p/acme/card/owner/repo%2312",
  // A repository-qualified reference with its slash encoded, which the core's
  // `test_the_default_front_end_is_a_setting.py` served the page at (#14).
  "/p/acme/card/acme%2Fweb%231",
  "/p/acme/preview/acme%2Fweb%231",
  "/p/acme/card/PROJ%2F7",
  "/p/acme/pr/12",
  "/p/acme/preview/12",
  "/p/acme/preview/",
  "/logs",
  "/logs/acme",
  "/logs/acme/12",
  "/product/acme",
];

describe("the page", () => {
  afterAll(() => router.history.destroy?.());

  it("knows the router's addresses", () => {
    // Without this a router read as empty would pass every test below.
    expect(routes).toEqual(expect.arrayContaining(["/", "/board", "/costs", "/product", "/p/$project/card/$ref"]));
  });

  it.each([...new Set([...routes.map(address), ...THE_CORES])])("is served at %s", async (path) => {
    const answer = await ask(port, path);
    expect(answer.status, `${path} is a page of the panel, and docker/panel.conf.template does not serve it there`).toBe(200);
    expect(answer.headers["x-stand-in"]).toBeUndefined();
    expect(answer.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(answer.headers["cache-control"]).toBe("no-store");
    expect(answer.text).toContain(PAGE);
  });

  it.each(["/costs?project=acme", "/p/acme/board?card=12&preview=1", "/p/my%20project", "/board/", "/p/acme/", "/p/acme/costs/tasks/acme%2Fweb%231"])("is served at %s", async (path) => {
    expect((await ask(port, path)).text).toContain(PAGE);
  });

  it("carries a policy that lets in this response's own styles and no other inline content", async () => {
    const [one, two] = await Promise.all([ask(port, "/"), ask(port, "/")]);
    const nonceOf = (text: string) => /<meta property="csp-nonce" nonce="([0-9a-f]{32})"/.exec(text)?.[1];
    expect(nonceOf(one.text)).toBeDefined();
    expect(nonceOf(one.text)).not.toBe(nonceOf(two.text));
    expect(one.text).not.toContain("__CSP_NONCE__");
    expect(one.headers["content-security-policy"]).toBe(`default-src 'self'; style-src 'self' 'nonce-${nonceOf(one.text)}'; frame-ancestors 'none'`);
    // The theme is a file: the policy would refuse a script written into the page.
    expect(one.text).not.toMatch(/<script(?![^>]*\bsrc=)/);
  });

  it("is not stored, and a POST to it is not answered with it", async () => {
    expect((await ask(port, "/", { method: "POST" })).status).toBe(405);
  });
});

describe("the files", () => {
  const files = docker("exec", inject("panel"), "find", "/usr/share/beeverforge-panel", "-type", "f")
    .split("\n")
    .map((file) => file.replace("/usr/share/beeverforge-panel", ""));
  const types: Record<string, string> = {
    css: "text/css; charset=utf-8",
    js: "application/javascript; charset=utf-8",
    svg: "image/svg+xml; charset=utf-8",
    woff2: "font/woff2",
    map: "application/octet-stream",
  };

  it("include the built page, its bundle and the files public/ holds, and no build manifest", () => {
    expect(files).toEqual(expect.arrayContaining(["/index.html", "/layer-order.css", "/theme.js", "/favicon.svg"]));
    expect(files.filter((file) => file.startsWith("/assets/") && file.endsWith(".js")).length).toBeGreaterThan(1);
    expect(files.filter((file) => file.includes(".vite"))).toEqual([]);
  });

  it("are each served as what they are: the hashed ones for a year, the others asked about every time", async () => {
    for (const file of files.filter((name) => name !== "/index.html")) {
      const answer = await ask(port, file);
      expect(answer.status, `${file} is in the image and nothing serves it: see docker/panel.conf.template`).toBe(200);
      expect(answer.headers["x-stand-in"], file).toBeUndefined();
      expect(answer.headers["content-type"], file).toBe(types[file.split(".").pop()!]);
      expect(answer.headers["cache-control"], file).toBe(file.startsWith("/assets/") ? YEAR : "no-cache");
    }
  });

  it("are compressed for a browser that asks", async () => {
    const bundle = files.find((file) => file.startsWith("/assets/") && file.endsWith(".js"))!;
    for (const path of ["/", "/layer-order.css", bundle]) {
      expect((await ask(port, path, { headers: { "accept-encoding": "gzip" } })).headers["content-encoding"], path).toBe("gzip");
    }
  });

  it("that are not there are said so, and not remembered as missing", async () => {
    const answer = await ask(port, "/assets/gone-Aa1.js");
    expect(answer.status).toBe(404);
    expect(answer.headers["cache-control"]).toBeUndefined();
  });
});
