import { describe, expect, it } from "vitest";
import { READ, WORDS } from "../testing/words";
import { needLabel, readWords } from "./words";

describe("the server's words", () => {
  it("are read whole from what the contract publishes", () => {
    expect(WORDS.stations.map((s) => s.key)).toEqual(READ.stations.map((s) => s.key));
    expect([...WORDS.states.keys()]).toEqual(READ.states.map((s) => s.key));
    expect([...WORDS.needs.keys()]).toEqual(READ.needs.map((n) => n.key));
    expect([...WORDS.stages.keys()]).toEqual(READ.board_stages.map((b) => b.key));
    expect([...WORDS.gate.keys()]).toEqual(READ.gate_answers.map((a) => a.key));
    expect([...WORDS.deploys.keys()]).toEqual(READ.deploys.map((d) => d.key));
    expect([...WORDS.attention]).toEqual(READ.attention);
    expect(WORDS.streamEnded).toBe(READ.stream_ended);
    expect([...WORDS.requirementStatuses.keys()]).toEqual(READ.requirement_statuses.map((r) => r.status));
    expect(WORDS.requirementStatuses.get("accepted")?.acts).toEqual(READ.requirement_statuses.find((r) => r.status === "accepted")?.acts);
    expect(WORDS.brand).toBe("Acme Factory");
  });

  it("are refused by name when a part is missing", () => {
    expect(() => readWords({ ...READ, brand: "", needs: [] })).toThrow("missing brand, needs");
    expect(() => readWords({ ...READ, states: [{ key: "todo" }] })).toThrow("the sentence of state todo");
    expect(() => readWords(null)).toThrow("missing stations");
    expect(() => readWords({ ...READ, requirement_statuses: [] })).toThrow("missing requirement_statuses");
    expect(() => readWords({ ...READ, requirement_statuses: [{ status: "proposed", acts: [] }] })).toThrow("the meaning of requirement status proposed");
  });

  it("show a kind they do not label as the server wrote it", () => {
    expect(needLabel(WORDS, "over_quota")).toBe("over quota");
  });
});
