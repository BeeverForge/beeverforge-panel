// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#228. A link built from what the server or a person sent opens only
// over http(s): every other address is refused, whatever its spelling.
import { describe, expect, it } from "vitest";
import { safeHref } from "./safeHref";

const here = window.location.origin;

describe("an address the panel may link to", () => {
  it.each([
    ["https://forge.example/acme/pull/7", "https://forge.example/acme/pull/7"],
    ["http://temporal.example:8080/namespaces/default/workflows/w-7", "http://temporal.example:8080/namespaces/default/workflows/w-7"],
    ["HTTPS://Forge.Example/acme/pull/7", "https://forge.example/acme/pull/7"],
    // What the browser would follow, so what was checked is what is followed.
    ["http://web.7.acme.preview.localhost:8787", "http://web.7.acme.preview.localhost:8787/"],
  ])("is an absolute http(s) address: %s", (sent, href) => {
    expect(safeHref(sent)).toBe(href);
    expect(safeHref(sent, { rooted: false })).toBe(href);
  });

  it.each(["/auth/logout", "/p/acme/pr/7", "/auth/login?from=panel"])("is a path on this deployment, where the caller allows one: %s", (sent) => {
    expect(safeHref(sent)).toBe(`${here}${sent}`);
    expect(safeHref(sent, { rooted: false })).toBeNull();
  });
});

describe("an address the panel never links to", () => {
  it.each([
    ["a script", "javascript:alert(1)"],
    ["a script, spelled in capitals", "JavaScript:alert(1)"],
    ["a script, with a tab the parser drops", "java\tscript:alert(1)"],
    ["a script, behind a space", " javascript:alert(1)"],
    ["a script, behind a control character", "\u0001javascript:alert(1)"],
    ["an inline document", "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="],
    ["an old script", "vbscript:msgbox(1)"],
    ["a mail address", "mailto:ops@example.com"],
    ["a local file", "file:///etc/passwd"],
    ["an address with no scheme, which names a host", "//evil.example/x"],
    ["a backslash path, which a browser reads as a host", "/\\evil.example/x"],
    ["a backslash path, both ways", "\\\\evil.example/x"],
    ["a path with a tab the parser drops, which leaves a host", "/\t/evil.example/x"],
    ["a path with a line break the parser drops, which leaves a host", "/\n/evil.example/x"],
    ["a path relative to whatever page draws it", "relative/pull/1"],
    ["http written without its slashes", "http:evil.example"],
    ["a web address behind a space", " https://forge.example/acme/pull/7"],
    ["words", "not a url"],
    ["an address that does not parse", "https://"],
    ["nothing", ""],
  ])("is %s: %j", (_what, sent) => {
    expect(safeHref(sent)).toBeNull();
    expect(safeHref(sent, { rooted: false })).toBeNull();
  });

  it.each([null, undefined, 7, { href: "https://forge.example" }])("is anything but a string: %j", (sent) => {
    expect(safeHref(sent)).toBeNull();
  });
});
