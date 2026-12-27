// The numbers DESIGN.md promises of the tokens, worked out from the tokens themselves, in both themes.
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Rgb = [number, number, number];
const [dark, light] = readFileSync("src/styles/tokens.css", "utf8").split(':root[data-theme="light"]') as [string, string];
const themes = { dark, light };
const token = (theme: keyof typeof themes, name: string): Rgb => {
  const hex = new RegExp(`--${name}: #([0-9a-f]{6});`).exec(themes[theme])?.[1];
  if (!hex) throw new Error(`--${name} is no plain colour in ${theme}`);
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
};
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe.each(["dark", "light"] as const)("in the %s theme", (theme) => {
  // WCAG 1.4.11. The edge is what says a field is there.
  it.each(["ground", "cabinet", "raised"])("a field's edge holds 3:1 on --%s", (surface) => {
    expect(contrast(token(theme, "field-edge"), token(theme, surface))).toBeGreaterThanOrEqual(3);
  });

  // What the ask strip prints on its stock, in the conversation: its bands' words, and a link (#315).
  it.each(["card-ink", "card-3", "plate", "card-link"])("--%s holds 4.5:1 on card stock", (ink) => {
    expect(contrast(token(theme, ink), token(theme, "card"))).toBeGreaterThanOrEqual(4.5);
  });
  // While the red plate is answered the other rows step back, and can still be read and answered.
  describe("a row beside the plate being answered", () => {
    const css = readFileSync("src/features/floor/floor.module.css", "utf8");
    const rules = [...css.matchAll(/\.cabinet:has\(\.plate:focus-within\) \.row:not\(:has\(\.plate:focus-within\)\)([^{]*)\{([^}]*)\}/g)];
    const [row, stock] = rules.map((r) => r[2]!.trim());
    const saturate = Number(/^filter: saturate\(([\d.]+)\);$/.exec(row ?? "")?.[1]);
    const brightness = Number(/^filter: brightness\(([\d.]+)\);$/.exec(stock ?? "")?.[1]);
    const [R, G, B] = [0.213, 0.715, 0.072];
    /** What the filter `saturate(n)` makes of a colour (Filter Effects, 9.6.2). */
    const faded = (c: Rgb): Rgb => {
      const grey = (1 - saturate) * (R * c[0] + G * c[1] + B * c[2]);
      return c.map((v) => Math.min(1, Math.max(0, grey + saturate * v))) as Rgb;
    };
    const dimmed = (c: Rgb) => faded(c.map((v) => v * brightness) as Rgb);

    it("is changed by those two filters and nothing else", () => {
      expect(rules).toHaveLength(2);
      expect(saturate).toBeGreaterThan(0);
      expect(brightness).toBeGreaterThan(0);
    });
    it.each(["text", "text-2", "text-3", "alarm", "clock", "run", "link"])("keeps --%s at 4.5:1 on the cabinet", (ink) => {
      expect(contrast(faded(token(theme, ink)), faded(token(theme, "cabinet")))).toBeGreaterThanOrEqual(4.5);
    });
    it.each(["card-ink", "card-2", "card-3", "card-ok", "plate"])("keeps --%s at 4.5:1 on card stock", (ink) => {
      expect(contrast(dimmed(token(theme, ink)), dimmed(token(theme, "card")))).toBeGreaterThanOrEqual(4.5);
    });
  });
});

// The live dot runs all day on every page. A transform and an opacity are drawn without the page being
// styled again on each frame; a shadow was not.
it("the live dot moves by transform and opacity alone", () => {
  const css = readFileSync("src/ui/ui.module.css", "utf8");
  expect(css).toMatch(/\.dot\[data-pulse="true"\]::after \{[^}]*animation: breathe /);
  const frames = /@keyframes breathe \{([\s\S]*?)\n {2}\}/.exec(css)?.[1] ?? "";
  expect(new Set([...frames.matchAll(/([\w-]+): /g)].map((m) => m[1]))).toEqual(new Set(["opacity", "transform"]));
});

// The reading measure (#315): 57ch are about 75 characters of Archivo, and ch is of the element's own
// size, so the bubble and its text are the same 14px. That a line holds them is measured in a browser
// (e2e/stage/product-conversation.spec.ts).
it("a line of the conversation holds the reading measure, whoever wrote it", () => {
  expect(readFileSync("src/styles/tokens.css", "utf8")).toMatch(/--measure: 57ch;/);
  const css = readFileSync("src/features/product/product.module.css", "utf8");
  const widths = [...css.matchAll(/\n {2}\.bubble[^{]*\{([^}]*)\}/g)].flatMap((m) => [...m[1]!.matchAll(/max-width: ([^;]+);/g)].map((w) => w[1]));
  expect(widths.length).toBeGreaterThan(0);
  for (const width of widths) expect(width).toMatch(/^min\(calc\(var\(--measure\) \+ 30px\), \d+%\)$/);
  expect(/\n {2}\.thread \{([^}]*)\}/.exec(css)?.[1]).toContain("font-size: var(--t-14);");
});
