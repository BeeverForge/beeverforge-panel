// @vitest-environment node
// BeeverForge/beeverforge-panel#263. The simulator numbers the tech lead's narration as the core
// does (`runtime/temporal/workflow.py`, `CoordinatorWorkflow.say`): one coordinator per project,
// each counting from 1 and keeping its newest 50. Numbered across every project, it could not show
// a panel that took one project's id for another's.
import { describe, expect, it } from "vitest";
import { Factory } from "./factory.ts";

describe("the tech lead's narration in the simulator", () => {
  it("is numbered per project, from 1, so two projects use the same ids", () => {
    const factory = new Factory("http://127.0.0.1:1", 1);
    factory.narrate("atlas-docs", "picked up #3", "pickup");
    factory.narrate("atlas-docs", "merged #3", "merge");
    factory.narrate("harbour-ledger", "picked up #9", "pickup");
    expect(factory.coordinator.map((m) => [m.project, m.id])).toEqual([
      ["atlas-docs", 1],
      ["atlas-docs", 2],
      ["harbour-ledger", 1],
    ]);
  });

  it("keeps each project's newest 50, whatever the others say", () => {
    const factory = new Factory("http://127.0.0.1:1", 1);
    for (let i = 0; i < 55; i += 1) factory.narrate("atlas-docs", `line ${i}`, "pickup");
    factory.narrate("harbour-ledger", "picked up #9", "pickup");
    const atlas = factory.coordinator.filter((m) => m.project === "atlas-docs").map((m) => m.id);
    expect(atlas).toHaveLength(50);
    expect(atlas[0]).toBe(6);
    expect(atlas.at(-1)).toBe(55);
    expect(factory.coordinator.filter((m) => m.project === "harbour-ledger").map((m) => m.id)).toEqual([1]);
  });
});
