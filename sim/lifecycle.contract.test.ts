// @vitest-environment node
// Check what the simulator reads back after a person answers, not just while a job is parked.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Contract } from "./contract.ts";
import { Factory, Refused } from "./factory.ts";
import type { Job, Outcome, Step } from "./types.ts";
import { decisions, engineFrame, floor, inbox, jobDetail, journalJobs } from "./views.ts";

const contract = new Contract();

async function park(outcome: Outcome, target: NonNullable<Step["park"]>) {
  const f = new Factory("http://unused.invalid", 1);
  f.projects = [];
  // These actions would otherwise try to change the rig's board; no network is needed here.
  vi.spyOn(f, "act").mockResolvedValue({ ok: true });
  vi.spyOn(f, "refresh").mockResolvedValue();
  f.force("example", outcome);
  const job = await f.start("example", { ref: "1", column: "TO-DO", title: "Example card" }, false);
  for (let i = 0; i < 50; i++) {
    if (job.steps[job.step]?.park === target) return { f, job };
    if (job.status !== "running" || (job.steps[job.step]?.park && job.steps[job.step]?.park !== "rate_limit")) break;
    vi.setSystemTime(job.stepEndsAt + 1);
    f.tick();
  }
  throw new Error(`${outcome} did not reach ${target}`);
}

function validateReads(f: Factory, job: Job) {
  contract.response("GET", "/api/v1/temporal/jobs", 200, engineFrame(f));
  contract.response("GET", "/api/v1/floor", 200, floor(f));
  contract.response("GET", "/api/v1/inbox", 200, inbox(f));
  contract.response("GET", "/api/v1/decisions", 200, decisions(f));
  contract.response("GET", "/api/v1/jobs", 200, journalJobs(f));
  contract.response("GET", "/api/v1/jobs/{project}/{issue}/detail", 200, jobDetail(f, "example", "1"));
  contract.event("jobs", engineFrame(f));
  for (const event of job.events) contract.event("log", { ...event });
}

describe("contract after a simulated answer", () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    { outcome: "decision", target: "decision", answer: "decision" },
    { outcome: "rate_limit", target: "rate_limit", answer: "retry" },
    { outcome: "fail_hold", target: "fail_hold", answer: "retry" },
    { outcome: "fail_hold", target: "fail_hold", answer: "skip" },
    { outcome: "merge_human", target: "merge_gate", answer: "merge" },
    { outcome: "merge_human", target: "merge_gate", answer: "review" },
    { outcome: "merge_human", target: "merge_gate", answer: "adjust" },
    { outcome: "merge_human", target: "merge_gate", answer: "discard" },
    { outcome: "merge_comments", target: "merge_gate", answer: "address" },
    { outcome: "prod_approval", target: "prod_approval", answer: "approve" },
    { outcome: "wedged", target: "wedged", answer: "stop" },
  ] as const)("$outcome: $answer", async ({ outcome, target, answer }) => {
    vi.useFakeTimers();
    const { f, job } = await park(outcome, target);
    validateReads(f, job);
    switch (answer) {
      case "decision": f.resume("example", "1", "A"); break;
      case "retry": f.resume("example", "1"); break;
      case "skip": await f.skip("example", "1"); break;
      case "approve": f.approve("example", "1", { approver: "person", password: "not-a-secret", version: "1.0.0" }); break;
      case "stop": f.stop("example", "1", "test"); break;
      default: f.gate("example", "1", answer, "test adjustment");
    }
    validateReads(f, job);
    if (answer === "skip" || answer === "discard" || answer === "stop") {
      expect(job.status).not.toBe("running");
      expect(inbox(f)).toEqual([]);
    } else if (answer === "review") {
      expect(job.action?.kind).toBe("merge_wait");
    } else {
      expect(job.step).toBeGreaterThan(0);
      expect(job.action?.kind === "merge_wait" && !job.action.working && !job.action.auto).toBe(false);
    }
    // A gate answer can start a whole new pass. Validate each later view and journal row until
    // that pass finishes or asks a person again, rather than checking only the immediate frame.
    for (let i = 0; i < 50; i++) {
      validateReads(f, job);
      const step = job.steps[job.step];
      if (job.status !== "running" || (step?.park && step.park !== "rate_limit")) {
        if (answer === "merge" || answer === "approve") expect(job.status).toBe("completed");
        if (answer === "decision" || answer === "retry" || answer === "adjust" || answer === "address") expect(step?.park).toBe("merge_gate");
        return;
      }
      vi.setSystemTime(job.stepEndsAt + 1);
      f.tick();
    }
    throw new Error(`${answer} did not finish or park within 50 steps`);
  });

  it("keeps the reads valid when an approval is refused", async () => {
    vi.useFakeTimers();
    const { f, job } = await park("prod_approval", "prod_approval");
    expect(() => f.approve("example", "1", {})).toThrow(Refused);
    expect(job.state).toBe("awaiting_prod_approval");
    validateReads(f, job);
  });
});
