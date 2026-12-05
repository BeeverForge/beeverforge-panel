import { afterEach, describe, expect, it } from "vitest";
import { rememberOpener, restoreFocus } from "./returnFocus";

afterEach(() => {
  document.body.innerHTML = "";
});

function page(html: string) {
  document.body.innerHTML = html;
}

describe("returning focus", () => {
  it("goes back to the opener while it is still there", () => {
    page(`<main id="main"><button id="a">A</button></main>`);
    const a = document.getElementById("a")!;
    a.focus();
    const o = rememberOpener();
    document.body.focus();
    expect(restoreFocus(o)).toBe(true);
    expect(document.activeElement).toBe(a);
  });

  it("goes to the element that now stands for the same thing", () => {
    page(`<main id="main"><ul id="c1"><li><button data-focus-key="card:7" id="old">7</button></li></ul><ul id="c2"></ul></main>`);
    document.getElementById("old")!.focus();
    const o = rememberOpener();
    document.getElementById("old")!.remove();
    document.getElementById("c2")!.innerHTML = `<li><button data-focus-key="card:7" id="new">7</button></li>`;
    expect(restoreFocus(o)).toBe(true);
    expect(document.activeElement?.id).toBe("new");
  });

  it("goes to the nearest ancestor still in the document when nothing stands for it", () => {
    page(`<main id="main"><section id="row" ><div id="inner"><button id="gone">Stop…</button></div></section></main>`);
    document.getElementById("gone")!.focus();
    const o = rememberOpener();
    document.getElementById("inner")!.remove();
    expect(restoreFocus(o)).toBe(true);
    expect(document.activeElement?.id).toBe("row");
  });

  it("goes to the main region when the whole neighbourhood is gone, never to <body>", () => {
    page(`<main id="main"></main><div id="x"><button id="gone">x</button></div>`);
    document.getElementById("gone")!.focus();
    const o = rememberOpener();
    document.getElementById("x")!.remove();
    expect(restoreFocus(o)).toBe(true);
    expect(document.activeElement?.id).toBe("main");
  });

  it("goes to the main region when nothing held focus", () => {
    page(`<main id="main"></main>`);
    expect(restoreFocus(rememberOpener())).toBe(true);
    expect(document.activeElement?.id).toBe("main");
  });
});
