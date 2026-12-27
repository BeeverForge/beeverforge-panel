// BeeverForge/beeverforge-panel#315 (#225, decision 6). A long answer is cut between two of its blocks,
// near ABOUT words, and says how many words are left; a short one is never cut.
import { describe, expect, it } from "vitest";
import { ABOUT, cutAnswer, WORTH_HIDING } from "./longAnswer";

/** `n` words of prose on one line. */
const prose = (n: number, word = "word") => Array.from({ length: n }, () => word).join(" ");

describe("an answer", () => {
  it("of about 120 words or fewer is shown whole", () => {
    expect(cutAnswer(`${prose(60)}\n\n${prose(ABOUT - 60)}`)).toBeNull();
  });

  it("longer than that is cut between two paragraphs, and counts what is left", () => {
    expect(cutAnswer(`${prose(70)}\n\n${prose(55, "two")}\n\n${prose(90, "three")}`)).toEqual({ head: `${prose(70)}\n\n${prose(55, "two")}`, left: 90 });
  });

  it("is cut at the place nearest to 120 words, before it or after it", () => {
    expect(cutAnswer(`${prose(100)}\n\n${prose(200)}\n\n${prose(40)}`)?.left).toBe(240);
    expect(cutAnswer(`${prose(20)}\n\n${prose(130)}\n\n${prose(40)}`)?.left).toBe(40);
  });

  it("is shown whole when what is left is not worth a click, or when it is one block", () => {
    expect(cutAnswer(`${prose(125)}\n\n${prose(WORTH_HIDING - 1)}`)).toBeNull();
    expect(cutAnswer(prose(400))).toBeNull();
  });

  it("is cut between two items of a list, and never inside one", () => {
    const items = Array.from({ length: 10 }, (_, i) => `${i + 1}. ${prose(20)}\n   ${prose(10)}\n\n   ${prose(10)}`);
    const cut = cutAnswer(`What is left:\n\n${items.join("\n")}`)!;
    expect(cut.head).toBe(`What is left:\n\n${items.slice(0, 3).join("\n")}`);
    // The numbers of the list are not words.
    expect(cut.left).toBe(7 * 40);
  });

  it("does not leave a heading, or a line that leads into a list, with nothing under it", () => {
    const list = Array.from({ length: 6 }, () => `- ${prose(40)}`).join("\n");
    expect(cutAnswer(`${prose(112)}\n\nTwo things wait:\n\n${list}`)?.head).toBe(prose(112));
    expect(cutAnswer(`${prose(112)}\n\n## What is left\n\n${prose(100)}`)?.head).toBe(prose(112));
    expect(cutAnswer(`${prose(112)}\n\n**What is left:**\n\n${prose(100)}`)?.head).toBe(prose(112));
  });

  it("is not cut inside a code block, whatever it holds", () => {
    const code = `\`\`\`md\n${prose(60)}\n\n- ${prose(60)}\n\n~~~\n\n${prose(60)}\n\`\`\``;
    expect(cutAnswer(`${prose(30)}\n\n${code}\n\n${prose(50)}`)?.head).toBe(prose(30));
  });

  it("does not take a list for a new block where it goes on with a paragraph", () => {
    expect(cutAnswer(`${prose(118)}\n- ${prose(3)}\n- ${prose(60)}`)?.head).toBe(`${prose(118)}\n- ${prose(3)}`);
  });

  it("keeps where its links point, when that is written at its end", () => {
    const cut = cutAnswer(`See [the plan][1]. ${prose(110)}\n\n${prose(80)}\n\n[1]: https://example.com/plan`)!;
    expect(cut.head.endsWith("\n\n[1]: https://example.com/plan")).toBe(true);
    expect(cut.left).toBe(80);
  });
});
