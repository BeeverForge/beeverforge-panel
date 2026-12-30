// BeeverForge/beeverforge-panel#364. The server's sentences, for people who cannot run a command on the server: the
// clause that names one gives way to the deployment's sentence, and the reason beside it stays. The sentences are the
// core's own, with where it writes each at `contract/core-ref`.
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import { withoutCommands } from "./commands";
import { Refusal } from "./http";
import { wordRefusals } from "./offers";

const TELL = "Tell the platform team.";

describe("a sentence that names a command", () => {
  it.each([
    // floor/ladder.py, from box_prove.py: the reason is kept.
    ["borea will be refused — the box has never been proven — run `beeverforge box prove borea`", `borea will be refused — the box has never been proven. ${TELL}`],
    // floor/ladder.py: a command with no backticks, which its options tell.
    ["from a checkout, rebuild from its own source instead: docker compose --env-file .env.compose --profile build up -d --build", TELL],
    // adapters/sandbox/container.py: in brackets, and the whole clause goes with it.
    ["The box could not start; check that the Docker daemon answers (`docker info`)", `The box could not start. ${TELL}`],
    // adapters/sandbox/worktree.py: a separator inside a command or a bracket ends nothing.
    ["The branch is checked out elsewhere. Free it (it is safe; nothing is lost) with `git -C /srv/a — b worktree remove c`. Then resume it.", `The branch is checked out elsewhere. ${TELL} Then resume it.`],
    // actions/catalog.py: said once, however many it names.
    ["borea is registered. Once `beeverforge box prove borea` passes, it is ready. `beeverforge act enable -p borea` switches it on. its board is made", `borea is registered. ${TELL} Its board is made`],
    // approvals.py: a setting stands before it.
    ["Nobody can approve: `BEEVERFORGE_APPROVERS= beeverforge approver add ana`", TELL],
    // api/app.py cuts a long one, and the closing backtick with it.
    ["No proof. Run `beeverforge box prove a-line-with-a-very-long-na", `No proof. ${TELL}`],
    // adapters/extract/pdf.py
    ["Could not be read (from a checkout: pip install -e '.[ingest]'; or the published image)", TELL],
    ["The pull request is behind.\nRun `gh pr update-branch 7`.\nThen merge it.", `The pull request is behind. ${TELL} Then merge it.`],
    ["`gh auth login` first", TELL],
  ])("%s", (said, expected) => expect(withoutCommands(said, TELL)).toBe(expected));

  it("goes without a word where nothing is to be put right, and leaves the rest", () => {
    expect(withoutCommands("Waiting for the first line. The output is in `docker compose logs -f worker`.", "")).toBe("Waiting for the first line.");
    expect(withoutCommands("`beeverforge doctor`", "")).toBe("");
  });

  // The core cuts a long text, and a refusal can quote anything. What is never closed is a character like any other, so
  // the sentences after it end where they end, and stay.
  describe("with a bracket or a backtick that is never closed", () => {
    it.each([
      ["The box could not start. See why (`docker info`. Then resume it. Nothing is lost.", `The box could not start. ${TELL} Then resume it. Nothing is lost.`],
      ["No proof. Run `beeverforge box prove a-long-na… Then resume it. Nothing is lost.", `No proof. ${TELL} Nothing is lost.`],
      ["No proof. Run `beeverforge box prove a-long-na. Then resume it. Nothing is lost.", `No proof. ${TELL} Then resume it. Nothing is lost.`],
      // The next backtick opens a quotation of its own, and closes none.
      ["Run `beeverforge box prove a-long-na. The gate `npm test` is next. Nothing is lost.", `${TELL} The gate \`npm test\` is next. Nothing is lost.`],
      ["Run it (`gh auth login. The gate (`npm test`; it is slow) is next. Nothing is lost.", `${TELL} The gate (\`npm test\`; it is slow) is next. Nothing is lost.`],
      // Before the command, it takes none of the reason with it.
      ["The note was cut (at `a. The box is old; it was never proven. Run `beeverforge box prove a`.", `The note was cut (at \`a. The box is old; it was never proven. ${TELL}`],
    ])("%s", (said, expected) => expect(withoutCommands(said, TELL)).toBe(expected));
  });
});

// Every sentence of the server's goes through this on the page's own thread, so its time grows with the text's length and
// no faster, whatever the text is. A hundred thousand characters are read in milliseconds; at that length a time that
// grows with the square is seconds, and one that doubles with each quotation never ends.
describe("the time it takes", () => {
  const COMMAND = "Run `docker compose up`";
  const fill = (piece: string, length: number) => piece.repeat(Math.ceil(length / piece.length));

  describe.each([4_000, 100_000])("over %i characters", (length) => {
    it.each([
      ["quotations in a bracket never closed", `${COMMAND} (${fill("`a` ", length)}`],
      ["open brackets", `${COMMAND} ${fill("(", length)}`],
      ["open brackets, each with a word", `${COMMAND} ${fill("(a ", length)}`],
      ["open backticks", `${COMMAND} ${fill("`", length)}`],
      ["open backticks, each with a word", `${COMMAND} ${fill(" `a", length)}`],
      ["open brackets and backticks", `${COMMAND} ${fill("(`", length)}`],
      ["open brackets and backticks, each with a word", `${COMMAND} ${fill("(a `b ", length)}`],
      ["brackets in brackets", `${COMMAND} ${"(".repeat(length / 2)}${")".repeat(length / 2)}`],
      ["spaces before a word", `It is old${fill(" ", length)}now. ${COMMAND}.`],
      ["spaces after a stop", `It is old.${fill(" ", length)}${COMMAND}.`],
      ["dashes, colons and lines before a word", `It is old${fill(" —:\n", length)}now. ${COMMAND}.`],
      ["settings before no program", `${COMMAND} ${fill("`a=", length)}`],
      ["settings with a space, before no program", `${COMMAND} ${fill("`a=` a=", length)}`],
      ["words after a program", `${COMMAND} ${fill("git a-git ", length)}`],
      ["one long word after a program", `${COMMAND} git ${fill("a", length)}`],
      ["many commands", fill(`It is old. ${COMMAND}. `, length)],
    ])("%s", (_, text) => {
      // A regular expression that does not end holds the thread, and the runner's own timeout with it: this one stops it.
      const run = () => withoutCommands(text, TELL);
      expect(runInNewContext("run()", { run }, { timeout: 1_000 })).toContain(TELL);
    });
  });
});

describe("a sentence that names none", () => {
  it.each([
    "borea — working on #4: “Add a flag”",
    // Names, files and settings, in the core's own sentences.
    "Set `TEMPORAL_UI_URL` to `http://localhost:8080` in `.env.compose`; see `preview:` in `.beeverforge/project.yaml`",
    "the `gh` CLI is not installed",
    "git lets a branch be checked out in only one place - the Docker daemon did not remove the box",
    // What the PROJECT runs is evidence, and no remedy.
    "The gate `npm test` failed, and `make check` after it",
    "  spaces,\nlines  and all ",
    "",
  ])("is left as it is: %j", (said) => expect(withoutCommands(said, TELL)).toBe(said));
});

describe("a refusal", () => {
  afterEach(() => wordRefusals((text) => text));
  const detail = "The board could not be read. Run `gh auth login`.";

  it("says the server's sentence, and the deployment's in place of its command where the people here cannot run one", () => {
    expect(new Refusal(409, { detail }).message).toBe(detail);
    wordRefusals((text) => withoutCommands(text, TELL));
    const refused = new Refusal(409, { ok: false, message: detail });
    expect(refused.message).toBe(`The board could not be read. ${TELL}`);
    expect(refused.spoke).toBe(true);
    // What a program reads is the server's.
    expect(refused.body).toEqual({ ok: false, message: detail });
    expect(new Refusal(500, null).message).toBe("the API answered 500");
  });
});
