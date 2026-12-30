// @vitest-environment node
// No address the panel builds names the credential, but for the one that `src/api/http.ts::nameCredentialIn`
// gives it, which the floor's socket asks for where the server cannot read the cookie
// (`src/live/streamCredential.test.tsx` holds when).
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scan } from "./no-credential-in-an-address.ts";

/** Everything the panel ships: not its tests, their helpers, or the types generated from the contract. */
const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((path) => `src/${path.replaceAll("\\", "/")}`)
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && !/^src\/(testing|api\/generated)\//.test(path));

const found = (source: string) => scan("src/features/example.tsx", source).map((f) => f.what);

describe("the panel's addresses", () => {
  it("are what the check reads", () => {
    expect(sources).toEqual(expect.arrayContaining(["src/api/http.ts", "src/live/floorSocket.ts", "src/live/productSocket.ts", "src/live/engine.ts", "src/live/jobLog.ts"]));
    expect(sources.length).toBeGreaterThan(50);
  });

  it("name no credential, but for the one place that may", () => {
    const sites = sources.flatMap((path) => scan(path, readFileSync(path, "utf8")).map((f) => ({ at: `${path}:${f.line}`, said: `${path} ${f.what}` })));
    const allowed = ["src/api/http.ts gives an address a credential (token)", "src/live/floorSocket.ts names the credential in an address (nameCredentialIn)"];
    expect(sites.filter((s) => !allowed.includes(s.said)).map((s) => `${s.at} ${s.said}`)).toEqual([]);
    expect(sites.map((s) => s.said).sort()).toEqual(allowed);
  });
});

describe("the check", () => {
  it.each([
    ["a parameter set", `u.searchParams.set("token", t);`, "(token)"],
    ["a parameter added", `query.append("access_token", t);`, "(access_token)"],
    ["a query made of an object", `new URLSearchParams({ project, token: t });`, "(token)"],
    ["a query made of a short name", `new URLSearchParams({ credential });`, "(credential)"],
    ["a query made of pairs", `new URLSearchParams([["a", b], ["api_key", k]]);`, "(api_key)"],
    ["an address in a string", `const a = "/api/stream?token=" + t;`, "(token)"],
    ["an address in a template", "const a = `/api/stream?project=${p}&token=${t}`;", "(token)"],
    ["an address whose query comes after a filled part", "const a = `${base}?bearer=${t}`;", "(bearer)"],
    ["a fragment", "location.href = `/#secret=${t}`;", "(secret)"],
    ["the credential read", `import { get, token } from "../api/http";`, "reads the credential (token)"],
    ["the credential read by another name", `import { token as who } from "../../api/http";`, "reads the credential (token)"],
    ["the whole of http.ts taken", `import * as http from "../api/http";`, "takes all of http.ts"],
    ["the header taken apart", `const t = authHeaders().authorization;`, "authHeaders"],
    ["the credential read from storage", `localStorage.getItem("beeverforge_token");`, "is kept"],
    ["a second caller of the exception", `import { nameCredentialIn } from "../api/http";`, "nameCredentialIn"],
  ])("refuses %s", (_name, source, said) => {
    expect(found(source).join("\n")).toContain(said);
  });

  it.each([
    ["a parameter that names no credential", `u.searchParams.set("project", p);`],
    ["a request's header", `headers.set("authorization", "Bearer " + t);`],
    ["the headers of a request", `fetch(path, { headers: { ...authHeaders() } });`],
    ["a query of the page's own", "const a = `/api/v1/board/${p}?key=${key}&min_cost=${tokens}`;"],
    ["a form's field", `const a = { token: value };`],
    ["a sentence", `const a = "Paste the panel token its owner gave you.";`],
    ["a comment that names one", `// u.searchParams.set("token", t)\nconst a = 1;`],
  ])("allows %s", (_name, source) => {
    expect(found(source)).toEqual([]);
  });
});
