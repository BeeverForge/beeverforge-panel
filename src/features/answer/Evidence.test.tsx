// @vitest-environment jsdom
// BeeverForge/beeverforge-panel#368. How a note's lines under its question are drawn.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { questionOf, splitNote } from "./Answers";
import { Evidence } from "./Evidence";

afterEach(cleanup);

const block = (note: string) => render(<Evidence need={{ kind: "parked", note }} />).container.querySelector("pre[data-park-evidence]");

describe("a note's first line and the lines under it", () => {
  it("takes the first line with words in it as the question", () => {
    expect(splitNote("\n  stopped  \nstep: lint\n\n")).toEqual({ first: "stopped", rest: ["step: lint"] });
    expect(questionOf("parked", { kind: "parked", note: "stopped\nstep: lint" }, undefined)).toBe("stopped");
    expect(questionOf("parked", { kind: "parked", note: "\n" }, undefined)).toBe("It stopped and will not restart by itself.");
  });

  it("draws nothing for a note of one line", () => {
    expect(block("it stopped")).toBeNull();
  });

  it("keeps each line, links only web addresses, and leaves a sentence's last mark outside the link", () => {
    const pre = block("q\nrun: https://forge.example/r/1, then http://x.example/a?b=1).\nmailto:a@b.c ftp://x.example javascript:alert(1)")!;
    expect(pre.textContent).toBe("run: https://forge.example/r/1, then http://x.example/a?b=1).\nmailto:a@b.c ftp://x.example javascript:alert(1)");
    expect([...pre.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["https://forge.example/r/1", "http://x.example/a?b=1"]);
    expect([...pre.querySelectorAll("a")].every((a) => a.getAttribute("rel") === "noreferrer noopener")).toBe(true);
  });
});
