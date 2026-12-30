// @vitest-environment node
// BeeverForge/beeverforge-panel#14: the rules about the page's look that the core's
// tests/test_the_panel_is_pushed_to.py held `panel.html` to, held over this panel's source. Dark is the
// control room and the default, light is designed rather than inverted, every colour goes through the
// tokens so a theme cannot be broken by a rule that forgot it, the OS chooses only for a person whose theme
// is the system's where they sign in (#366), and the chrome carries no emoji ("muito cuidado com uso
// amador de emoji", the product owner, quoted by that guard).
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const TOKENS = "src/styles/tokens.css";
const walk = (root: string) => readdirSync(root, { recursive: true, encoding: "utf8" }).map((p) => `${root}/${p.replaceAll("\\", "/")}`);
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The custom properties a block of CSS declares, name to value. */
function declared(block: string): Map<string, string> {
  return new Map([...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

/** The body of the first rule whose selector is exactly `selector`. */
function rule(css: string, selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`${TOKENS} has no rule for ${selector}`);
  const open = css.indexOf("{", at);
  return css.slice(open + 1, css.indexOf("}", open));
}

const tokens = stripComments(readFileSync(TOKENS, "utf8"));
const dark = declared(rule(tokens, ":root"));
const light = declared(rule(tokens, ':root[data-theme="light"]'));

/** The colours a person reads state by, and the grounds they sit on. */
const SEMANTIC = ["--ground", "--cabinet", "--raised", "--rule", "--text", "--text-2", "--run", "--ok", "--alarm", "--plate", "--clock", "--link", "--focus"];

describe("the two themes", () => {
  it("are read from the tokens: dark the bare root, light the attribute", () => {
    expect(dark.size).toBeGreaterThan(40);
    expect(light.size).toBeGreaterThan(20);
    expect(tokens).not.toContain(':root[data-theme="dark"]');
  });

  it.each(SEMANTIC)("give %s a value of its own on each ground: a theme, not an inversion", (name) => {
    expect(dark.get(name), `${name} in the dark theme`).toBeDefined();
    expect(light.get(name), `${name} in the light theme`).toBeDefined();
    expect(light.get(name)).not.toBe(dark.get(name));
  });
});

describe("the colours", () => {
  const sheets = walk("src")
    .filter((p) => p.endsWith(".css") && p !== TOKENS)
    .map((path) => ({ path, css: stripComments(readFileSync(path, "utf8")) }));

  it("are read from every stylesheet but the tokens'", () => {
    expect(sheets.map((s) => s.path)).toEqual(expect.arrayContaining(["src/features/floor/floor.module.css", "src/styles/base.css"]));
  });

  it("go through the tokens: no stylesheet writes a colour of its own", () => {
    const stray = sheets.flatMap(({ path, css }) => [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => `${path}: ${m[0]}`));
    expect(stray, "a colour that bypasses the tokens breaks in the theme it was not written for").toEqual([]);
  });
});

describe("the theme", () => {
  const sources = [...walk("src"), ...walk("public"), "index.html"].filter((p) => /\.(css|tsx?|js|html)$/.test(p) && !/\.test\.tsx?$/.test(p));

  // The OS is asked for a person whose theme is the system's, as the server says it (#366), and in the two places that
  // take what the server says: `src/app/theme.test.tsx` holds the second.
  it("asks the OS in no other place", () => {
    const asking = sources.filter((p) => /prefers-color-scheme/.test(stripComments(readFileSync(p, "utf8")).replace(/^\s*\/\/.*$/gm, "")));
    expect(asking).toEqual(["src/app/theme.ts", "public/theme.js"]);
  });

  /** What the script that runs before the first paint leaves on the page. */
  function before(kept: Record<string, string> | null, osIsLight: boolean) {
    const dataset: { theme?: string } = {};
    runInNewContext(readFileSync("public/theme.js", "utf8"), {
      localStorage: {
        getItem: (key: string) => {
          if (!kept) throw new Error("denied");
          return kept[key] ?? null;
        },
      },
      document: { documentElement: { dataset } },
      matchMedia: (query: string) => ({ matches: query === "(prefers-color-scheme: light)" && osIsLight }),
    });
    return dataset.theme ?? "dark";
  }

  it.each([
    ["nothing is kept: dark is the default, whatever the OS is", {}, "dark", "dark"],
    ["the browser keeps nothing", null, "dark", "dark"],
    ["light was chosen here", { bf_theme: "light" }, "light", "light"],
    ["light was chosen here, and the server said dark", { bf_theme: "light", bf_theme_served: "dark" }, "light", "light"],
    ["dark was chosen here, and the server said light", { bf_theme: "dark", bf_theme_served: "light" }, "dark", "dark"],
    ["dark was chosen here, and the server said the system's", { bf_theme: "dark", bf_theme_served: "system" }, "dark", "dark"],
    ["the server said light last time", { bf_theme_served: "light" }, "light", "light"],
    ["the server said dark last time", { bf_theme_served: "dark" }, "dark", "dark"],
    ["the server said the system's last time", { bf_theme_served: "system" }, "dark", "light"],
    ["what is kept is no theme", { bf_theme: "sepia", bf_theme_served: "blue" }, "dark", "dark"],
  ])("before the first paint, when %s", (_, kept, onADarkOs, onALightOs) => {
    expect([before(kept, false), before(kept, true)]).toEqual([onADarkOs, onALightOs]);
  });
});

describe("the chrome", () => {
  const screens = walk("src").filter((p) => /\.(tsx?|css)$/.test(p) && !/\.test\.tsx?$/.test(p) && !/^src\/(testing|api\/generated)\//.test(p));

  // The core guard's own range, the pictographs: a ✓ or an arrow is type, not an emoji.
  it("carries no emoji", () => {
    expect(screens.length).toBeGreaterThan(50);
    const found = screens.flatMap((path) => [...readFileSync(path, "utf8").matchAll(/[\u{1F300}-\u{1FAFF}]/gu)].map((m) => `${path}: ${m[0]}`));
    expect(found).toEqual([]);
  });
});
