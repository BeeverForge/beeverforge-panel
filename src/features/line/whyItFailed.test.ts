// BeeverForge/beeverforge-panel#465. What a job's `why` says before it quotes the beginning of the text the job
// failed with. The two are the core's (`_the_park_of_a_failed_run_job`): the note folds the text to one line and
// cuts it, so the quotation is found with its spaces folded, and only where the sentence ends in it.
import { describe, expect, it } from "vitest";
import { leadInto } from "./whyItFailed";

const FAILURE = "ApplicationError: RuntimeError: could not start the box 'acme-5' (docker run exited 125):\n  Unable to find image 'acme-python:latest' locally\n  docker: Error response from daemon: pull access denied";
const NOTE = "job errored after retries: ApplicationError: RuntimeError: could not start the box 'acme-5' (docker run exited 125): Unable to find image…";

describe("what comes before the beginning of the failure", () => {
  it("is all that is left of a note that ends in it, whether it was cut at a word, inside one or not at all", () => {
    expect(leadInto(NOTE, FAILURE)).toBe("job errored after retries:");
    expect(leadInto(NOTE.replace("image…", "ima…"), FAILURE)).toBe("job errored after retries:");
    expect(leadInto("job errored after retries: ValueError: no", "ValueError: no")).toBe("job errored after retries:");
    expect(leadInto("ValueError: no", "ValueError: no")).toBe("");
  });

  it("is not told where the sentence goes on after the quotation: what follows is an instruction", () => {
    expect(leadInto(`the worker went away: ${NOTE.slice(27)}. Resume it when the worker stays up`, FAILURE)).toBeNull();
  });

  it("is not told where the note says something else, or the start of the text was not kept", () => {
    expect(leadInto("Set aside by Ana: not needed any more", FAILURE)).toBeNull();
    expect(leadInto(NOTE, `…${FAILURE.slice(60)}`)).toBeNull();
    // A word that happens to begin both is no quotation.
    expect(leadInto("it stopped on an ApplicationError:", FAILURE)).toBeNull();
  });
});
