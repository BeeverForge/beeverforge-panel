// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#228. A refused read sends the browser to the sign-in page the server
// named only when that page is on the web or on this deployment.
import { describe, expect, it } from "vitest";
import { signInAt, stepUpAt } from "./signIn";

describe("the sign-in a production release asks for again", () => {
  it("is this deployment's own page, told to ask again and where to come back to", () => {
    expect(stepUpAt("/p/acme/board?card=7")).toBe("/auth/login?step_up=1&next=%2Fp%2Facme%2Fboard%3Fcard%3D7");
  });
});

describe("the sign-in page a refused read goes to", () => {
  it("is the server's page on this deployment, told where to come back to", () => {
    expect(signInAt("/auth/login", "/p/acme/board?card=7")).toBe(`${window.location.origin}/auth/login?next=%2Fp%2Facme%2Fboard%3Fcard%3D7`);
  });

  it("is a web address the server named", () => {
    expect(signInAt("https://sso.example/login", "/")).toBe("https://sso.example/login?next=%2F");
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "vbscript:msgbox(1)", "//evil.example/login", "login"])("is nowhere at %s", (login) => {
    expect(signInAt(login, "/")).toBeNull();
  });
});
