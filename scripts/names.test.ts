// @vitest-environment node
// BeeverForge/beeverforge-panel#17: the names the core's guards refuse in `panel.html` are refused
// here, read from those guards as `contract/core-ref` has them. Each rule is shown red on a planted
// name and green beside it, as the core's guards are, before the tree is held to it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LINE_PAGES } from "../src/app/lines.ts";
import { said as words, screens as shipped } from "./one-language.ts";
import {
  ALLOWED,
  CORE_COPIES,
  check,
  coreNames,
  files,
  findings,
  headingProps,
  headings,
  held,
  MIRRORS,
  screenHeadingProps,
  walk,
  type CoreNames,
  type HeadingProps,
  type Rule,
} from "./names.ts";

const names = coreNames();
const screens = screenHeadingProps();
const copy = (file: string) => readFileSync(`${CORE_COPIES}/${file}`, "utf8");
const said = (path: string, source: string, read: CoreNames = names) => findings(path, source, read).map((f) => `${f.rule}: ${f.name}`);
const by = (rule: Rule, path: string, source: string, props?: HeadingProps) =>
  findings(path, source, names, props)
    .filter((f) => f.rule === rule)
    .map((f) => f.name);
/** The core's guard with `from` written as `to`: a guard that grew, or one that changed shape. */
const editing = (file: string, from: string | RegExp, to: string) => (read: string) => {
  if (read !== file) return copy(read);
  const before = copy(read);
  const after = before.replace(from, to);
  if (after === before) throw new Error(`${file} no longer has ${from}`);
  return after;
};

describe("the rules", () => {
  it("are read from the core's guards", () => {
    expect(names.headingVendors).toContain("GitHub");
    expect(names.chatVendors).toContain("slack");
    expect(names.chatPhrases).toContainEqual(["ms", "teams"]);
    expect("x openfactory-jobs".match(names.formerName)).toEqual(["openfactory-jobs"]);
    expect(names.formerProse).toBe("OpenFactory");
    expect(".sdlc/project.yaml".match(names.retiredName)).toEqual(["sdlc"]);
    expect(names.refusedRoutes).toEqual(["/api/github/ratelimit"]);
    expect(names.refusedHosts).toEqual(["github.com"]);
    expect(names.removals).toContain("openfactory-environment");
  });

  it("each names the core file it is read from, and that file is the one copied", () => {
    for (const [rule, path] of Object.entries(MIRRORS)) {
      expect(path).toMatch(/^tests\/test_\w+\.py$/);
      expect(existsSync(`${CORE_COPIES}/${path.split("/").at(-1)}`), rule).toBe(true);
    }
  });

  it("holds a name the core adds to a guard, from the next pull", () => {
    const vendor = coreNames(editing("test_the_core_names_no_vendor.py", '"zulip",', '"zulip", "kakaotalk",'));
    expect(said("src/x.ts", `const via = "kakaotalk";`, vendor)).toEqual(["chat-vendor: kakaotalk"]);
    expect(said("src/x.ts", `const via = "kakaotalk";`)).toEqual([]);
    // A route and a host neither naming a vendor of the heading guard: refused only because the
    // guards that hold them absent say so.
    const route = coreNames(editing("test_public_core_names_no_forge.py", '"/api/github/ratelimit" not in page', '"/api/github/ratelimit" not in page and "/api/v1/forge_quota" not in page'));
    expect(said("src/x.ts", `get("/api/v1/forge_quota")`, route)).toEqual(["vendor-route: /api/v1/forge_quota"]);
    expect(said("src/x.ts", `get("/api/v1/forge_quota")`)).toEqual([]);
    const host = coreNames(editing("test_a_local_deployment_names_no_vendor.py", /^def test_the_board_link_costs/m, 'def held():\n    assert "forge.example" not in code_only(x)\n\n\ndef test_the_board_link_costs'));
    expect(said("src/x.ts", `const u = "https://eu.forge.example/x";`, host)).toEqual(["vendor-host: eu.forge.example"]);
    expect(said("src/x.ts", `const u = "https://eu.forge.example/x";`)).toEqual([]);
  });

  it("fails rather than hold nothing when a guard stops defining what is read", () => {
    const failing = (file: string, from: string | RegExp, to: string) => () => coreNames(editing(file, from, to));
    expect(failing("test_the_panel_names_no_vendor.py", /^VENDORS =/m, "RENAMED =")).toThrow(/no longer defines VENDORS/);
    expect(failing("test_new_code_says_no_openfactory_name.py", /^NAME =/m, "RENAMED =")).toThrow(/no longer defines NAME/);
    expect(failing("test_the_namespace_is_the_products_name.py", /^OLD_NAME =/m, "RENAMED =")).toThrow(/no longer defines OLD_NAME/);
    expect(failing("test_public_core_names_no_forge.py", '" not in page and', '" not in the_page and')).toThrow(/read nothing for refusedRoutes/);
    expect(failing("test_a_local_deployment_names_no_vendor.py", "not in code_only(", "not in source_of(")).toThrow(/read nothing for refusedHosts/);
    expect(() => coreNames((file) => (file === "deprecations.py" ? "" : copy(file)))).toThrow(/read nothing for removals/);
  });
});

describe("a chat vendor (test_the_core_names_no_vendor.py)", () => {
  it.each([
    ["a string", "src/x.ts", `const via = "slack";`, "slack"],
    ["a definition", "src/x.ts", `function slackHandler() {}`, "slackHandler"],
    ["an attribute", "src/x.ts", `const c = project.slack_channel;`, "slack_channel"],
    ["a class", "src/x.ts", `f(new SlackBot());`, "SlackBot"],
    ["an import", "src/x.ts", `import { WebClient } from "@slack/web-api";`, "slack/web-api"],
    ["a template", "src/x.ts", "const kind = name ? `notifier.${name}` : `channel.Discord`;", "channel.Discord"],
    ["a phrase", "src/x.ts", `log("posted to MS Teams");`, "MS Teams"],
    ["an argument", "src/x.ts", `function f(whatsappToken = "") { return 1; }`, "whatsappToken"],
    ["a screen's text", "src/x.tsx", `const A = () => <p>Talk to us on Telegram</p>;`, "Telegram"],
    ["a pattern", "src/x.ts", `const via = /mattermost/i;`, "/mattermost/i"],
    ["a document", "docs/x.md", `Answer in the Slack thread.`, "Slack"],
    ["a workflow", ".github/workflows/x.yml", `channel: slack # the chat`, "slack"],
    ["the page", "index.html", `<p>Rocket Chat</p>`, "Rocket Chat"],
    ["a built script", "dist/assets/x.js", `var a="zulip";`, "zulip"],
  ])("is refused in %s", (_what, path, source, name) => {
    expect(by("chat-vendor", path, source)).toEqual([name]);
  });

  it.each([
    ["a line comment", "src/x.ts", `// the slack add-on reads this\nconst x = 1;`],
    ["a doc comment", "src/x.ts", `/** What the Slack listener used to do. */\nfunction f() {}`],
    ["a comment inside a template", "src/x.ts", "const t = `a ${/* slack */ b}`;"],
    ["a screen's comment", "src/x.tsx", `const A = () => <p>{/* the Slack card */}Hi</p>;`],
    ["a word that only starts like one", "src/x.ts", `const x = "discordarem";`],
    ["teams of people", "src/x.ts", `const teams = ["backend", "frontend"];`],
    ["a comment after an address", "src/x.ts", `const url = "https://example.org//path"; // slack`],
    ["a document's comment", "docs/x.md", `<!-- the Slack add-on -->\nAnswer here.`],
    ["a workflow's comment", ".github/workflows/x.yml", `# channel: slack\nx: 1`],
    ["a style's comment", "src/x.css", `/* slack */ .a { color: red; }`],
  ])("is not read in %s", (_what, path, source) => {
    expect(by("chat-vendor", path, source)).toEqual([]);
  });
});

describe("an OpenFactory 0.7 name (test_new_code_says_no_openfactory_name.py)", () => {
  it("is seen in every shape a script says it, and the product named in a sentence is not one", () => {
    const planted = [
      `import openfactory from "openfactory";`,
      `const PATH = "~/.openfactory/env";`,
      "const ENV = `OPENFACTORY_${name}`;",
      `const QUEUE = "openfactory-jobs";`,
      `class OpenFactoryError extends Error {}`,
      `const client = openFactory();`,
      `const mine = myOpenFactory;`,
      `class OpenFactory {}`,
      `const SPELLINGS = ["Open-Factory", "open_factory", "Openfactory", "OpenFactory-cli"];`,
      `// a comment naming openfactory.adapters`,
      `const SAID = "upgrading from OpenFactory 0.7, or from OpenFactory. **OpenFactory 0.7**";`,
      `const OTHER = "openfactoryx reopenfactory";`,
    ].join("\n");
    expect(by("former-name", "src/x.ts", planted).sort()).toEqual(
      [
        "openfactory",
        "openfactory",
        "~/.openfactory/env",
        "OPENFACTORY_",
        "openfactory-jobs",
        "OpenFactoryError",
        "openFactory",
        "myOpenFactory",
        "OpenFactory",
        "Open-Factory",
        "open_factory",
        "Openfactory",
        "OpenFactory-cli",
      ].sort(),
    );
  });

  it.each([
    ["a shell script", "scripts/x.bash", `# OPENFACTORY_WORK_DIR in a comment\ncase $n in OPENFACTORY_*) unset "$n" ;; esac`, ["OPENFACTORY_*"]],
    ["an image", "docker/Dockerfile", `# openfactory in a comment\nCOPY openfactory ./openfactory`, ["openfactory", "./openfactory"]],
    ["a document", "README.md", `Write \`.openfactory/project.yaml\`. Upgrading from OpenFactory 0.7 is said.`, [".openfactory/project.yaml"]],
    ["a configuration's trailing remark", "docker/x.conf", `key value;  # names openfactory in a remark`, []],
  ])("is seen in %s, and its comments are not read", (_what, path, source, found) => {
    expect(by("former-name", path, source)).toEqual(found);
  });
});

describe("the retired name (test_the_namespace_is_the_products_name.py)", () => {
  it("is seen as a token in every shape, and not inside a longer word or a comment", () => {
    const planted = [
      `const PATH = ".sdlc/project.yaml";`,
      "const BRANCH = `sdlc/${ticket}`;",
      `const LABEL = "sdlc-working";`,
      `const ENV = "SDLC_FORGE_TOKEN";`,
      `const STATE = "sdlc:";`,
      `const NOT_IT = "sdlcfoo";`,
      `// a comment that says .sdlc is not a constant at all`,
    ].join("\n");
    expect(by("retired-name", "src/x.ts", planted)).toEqual([".sdlc/project.yaml", "sdlc/", "sdlc-working", "SDLC_FORGE_TOKEN", "sdlc:"]);
    expect(by("retired-name", "docs/x.md", "Write the manifest to `.sdlc/project.yaml`.")).toEqual([".sdlc/project.yaml"]);
  });
});

describe("a heading (test_the_panel_names_no_vendor.py)", () => {
  it.each([
    ["a heading's text", `const A = () => <h2>CI checks (GitHub)</h2>;`, "CI checks (GitHub)"],
    ["a string drawn in a heading", `const A = () => <h3>{ok ? "Claude Code" : "Runs"}</h3>;`, "Claude Code"],
    ["an element inside a heading", `const A = () => <h1>Runs on <b>Bedrock</b></h1>;`, "Bedrock"],
    ["a dialog primitive's title", `const A = () => <D.Title>Sign in to GitLab</D.Title>;`, "Sign in to GitLab"],
    ["the panel's dialog's title", `const A = () => <Dialog open title="Sign in to Jira" onOpenChange={f}>x</Dialog>;`, "Sign in to Jira"],
  ])("is refused when %s names a vendor", (_what, source, name) => {
    expect(by("heading-vendor", "src/x.tsx", source, screens)).toEqual([name]);
  });

  // Both uses are planted in every case, and only the defined component's is a heading: the name
  // found says which prop was followed.
  it.each([
    ["it draws in an h2", `function Section({ title, children }) { return <section><h2>{title}</h2>{children}</section>; }`, "GitHub status"],
    ["it draws in an h2 through its props", `const Section = memo((props) => <h2>{props.title ?? "…"}</h2>);`, "GitHub status"],
    ["it hands on to the panel's dialog", `function Confirm({ title }) { return <Dialog open title={title} onOpenChange={f}>x</Dialog>; }`, "Jira"],
    ["it renames on the way in", `function Section({ title: heading }) { return <h2>{heading}</h2>; }`, "GitHub status"],
  ])("is refused in a component's prop %s", (_what, component, name) => {
    const source = `${component}\nconst Section2 = () => <Section title="GitHub status" />;\nconst Confirm2 = () => <Confirm title="Jira" />;`;
    expect(by("heading-vendor", "src/x.tsx", source, headingProps([{ path: "src/x.tsx", source }], screens))).toEqual([name]);
  });

  it("is not a component's prop read through another value", () => {
    const source = `function Run({ job, tone, title }) { return <h2 className={tone}>{job.title} {title}</h2>; }\nconst A = () => <Run job={{ title: "x", via: "GitHub" }} tone="Azure" title="Runs" />;`;
    // The component is seen, and only the prop it draws itself is followed.
    expect(headingProps([{ path: "src/x.tsx", source }]).get("Run")).toEqual(new Set(["title"]));
    expect(by("heading-vendor", "src/x.tsx", source)).toEqual([]);
  });

  it.each([
    ["the value the server answered", `const A = () => <h2>CI checks ({provider})</h2>;`],
    ["a vendor outside a heading", `const A = () => <p title="GitHub">GitHub</p>;`],
    ["a heading's own attribute", `const A = () => <h2 className="github">Checks</h2>;`],
    ["an attribute of an element inside it", `const A = () => <h2><Badge tone="azure" />Checks</h2>;`],
    ["a comment in a heading", `const A = () => <h2>{/* GitHub only */}Checks</h2>;`],
  ])("allows %s", (_what, source) => {
    expect(by("heading-vendor", "src/x.tsx", source)).toEqual([]);
  });

  it("reads the panel's headings, so a rule over none cannot pass", () => {
    const read = files()
      .filter((p) => p.startsWith("src/") && p.endsWith(".tsx"))
      .flatMap((p) => headings(p, readFileSync(p, "utf8"), screens).map((h) => h.text));
    expect(read.length).toBeGreaterThanOrEqual(20);
    expect(read).toContain("The forge refused the merge");
    expect(read).toContain("This deployment asks for a credential");
    expect(read).toContain("Find a card, a line, a page or an action");
  });

  it("finds, in the screens, the props a component draws as a heading", () => {
    expect(screens.get("Dialog")).toEqual(new Set(["title"]));
    expect([...screens.keys()].length).toBeGreaterThanOrEqual(5);
  });

  it("sees a vendor planted in a real screen's heading", () => {
    const real = readFileSync("src/features/costs/CostsPage.tsx", "utf8");
    expect(real).toContain("<h2>Spend per day</h2>");
    expect(by("heading-vendor", "src/features/costs/CostsPage.tsx", real)).toEqual([]);
    expect(by("heading-vendor", "src/features/costs/CostsPage.tsx", real.replace("<h2>Spend per day</h2>", "<h2>Spend per day on Claude</h2>"))).toEqual(["Spend per day on Claude"]);
  });
});

describe("a route (test_public_core_names_no_forge.py)", () => {
  it("is refused when it names a vendor, in the source and in the build", () => {
    expect(by("vendor-route", "src/api/x.ts", `get("/api/github/ratelimit")`)).toEqual(["/api/github/ratelimit"]);
    expect(by("vendor-route", "dist/assets/x.js", "get(`/api/v1/jira/${key}`)")).toEqual(["/api/v1/jira/"]);
    expect(by("vendor-route", "src/api/x.ts", `get("/api/v1/budget")`)).toEqual([]);
  });
});

describe("a vendor's address (test_a_local_deployment_names_no_vendor.py)", () => {
  it("is refused in the panel's own screens", () => {
    expect(by("vendor-host", "src/x.ts", `const url = "https://github.com/" + owner;`)).toEqual(["github.com"]);
    expect(by("vendor-host", "src/x.tsx", "const A = () => <a href={`https://dev.azure.com/${org}`}>Board</a>;")).toEqual(["dev.azure.com"]);
  });

  it.each([
    ["an address the deployment gave", "src/x.ts", `const url = links.board;`],
    ["another host", "src/x.ts", `const url = "https://example.org/github";`],
    ["a comment", "src/x.ts", `// https://github.com/BeeverForge/beeverforge-oss\nconst a = 1;`],
    ["an identifier", "src/x.ts", `const github = 1;`],
    ["the scripts that fetch the core", "scripts/x.mjs", `fetch("https://api.github.com/repos")`],
    ["a dependency in the build", "dist/assets/x.js", 'var u="https://github.com/syntax-tree/hast-util-to-jsx-runtime";'],
  ])("is not read in %s", (_what, path, source) => {
    expect(by("vendor-host", path, source)).toEqual([]);
  });
});

// BeeverForge/beeverforge-panel#367. The product owner's page is called the room: "Product" is the thing
// being built, and a page of that name could not be told from it. This rule is the panel's own; the
// core's guards say nothing of it. A name is refused where one is given: a heading, the last word of a
// find box's entry or a tab ("borea · Product"), and a sentence that sends somebody to a "product page".
describe("the product owner's page is not called Product (#367)", () => {
  const named = (path: string, source: string, props?: HeadingProps) => [
    ...headings(path, source, props).map((h) => h.text.trim()).filter((text) => /^(the )?product( page)?$/i.test(text)),
    ...words(path, source).map((s) => s.text.trim()).filter((text) => /(^|\s)Product$/.test(text) || /\bproduct( owner['’]s)? page\b/i.test(text)),
  ];

  it.each([
    ["a heading", "const A = () => <h1>Product</h1>;"],
    ["a tab's label", 'const p = { page: "product", label: "Product" };'],
    ["a find box's entry", "const A = () => <p>{n} · Product</p>;"],
    ["an entry's value", "const v = `${n} Product`;"],
    ["a sentence", 'const t = "Open it on the product page";'],
    ["a sentence about whose it is", "const A = () => <p>the product owner's page is refused to it</p>;"],
  ])("refuses it in %s", (_where, source) => {
    expect(named("src/x.tsx", source)).not.toEqual([]);
  });

  it.each([
    ["the room", "const A = () => <h1>Room</h1>;"],
    ["the thing being built", 'const t = "What the product promises";'],
    ["the word that still finds the page", 'const k = ["product"];'],
    ["a comment", "// the Product page\nconst a = 1;"],
  ])("does not read %s as it", (_what, source) => {
    expect(named("src/x.tsx", source)).toEqual([]);
  });

  it("holds the panel's screens, and the line's page at that address is the room", () => {
    const read = shipped();
    expect(read).toEqual(expect.arrayContaining(["src/app/lines.ts", "src/app/CommandPalette.tsx", "src/features/product/ProductPage.tsx"]));
    expect(read.flatMap((path) => named(path, readFileSync(path, "utf8"), screens).map((text) => `${path}: ${text}`))).toEqual([]);
    expect(LINE_PAGES.filter((p) => p.to === "/p/$project/product").map((p) => p.label)).toEqual(["Room"]);
  });
});

describe("what is read", () => {
  const read = files();

  it("is every kind of file the panel is made of", () => {
    for (const path of [
      "src/main.tsx",
      "src/features/costs/CostsPage.tsx",
      "scripts/stage.bash",
      "scripts/pull-contract.mjs",
      "docs/PARITY.md",
      "README.md",
      "index.html",
      "public/theme.js",
      "docker/Dockerfile",
      ".github/workflows/ci.yml",
      "contract/README.md",
    ]) {
      expect(read, path).toContain(path);
    }
  });

  it("never enters a node_modules, wherever one is", () => {
    const root = mkdtempSync(join(tmpdir(), "names-")).replaceAll("\\", "/");
    try {
      mkdirSync(`${root}/src/node_modules/pkg`, { recursive: true });
      writeFileSync(`${root}/src/node_modules/pkg/index.js`, `var a = "slack";`);
      writeFileSync(`${root}/src/a.ts`, "export {};");
      const out: string[] = [];
      walk(`${root}/src`, out);
      expect(out).toEqual([`${root}/src/a.ts`]);
      expect(() => walk(`${root}/src/node_modules/pkg`, [])).toThrow(/reached node_modules/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is never node_modules, a test, the core's own files or this rule", () => {
    expect(read.filter((p) => p.split("/").includes("node_modules"))).toEqual([]);
    expect(read.filter((p) => /\.test\.tsx?$/.test(p) || p.startsWith("src/testing/"))).toEqual([]);
    expect(read.filter((p) => p.startsWith("contract/") && p !== "contract/README.md")).toEqual([]);
    expect(read).not.toContain("scripts/names.ts");
    expect(read).not.toContain("package-lock.json");
  });
});

describe("what is allowed", () => {
  it("is exact: another name in an allowed file is held like any other", () => {
    const stage = readFileSync("scripts/stage.bash", "utf8");
    expect(held(findings("scripts/stage.bash", stage, names))).toEqual([]);
    const more = held(findings("scripts/stage.bash", `${stage}\necho "$OPENFACTORY_HOME"\n`, names));
    expect(more.map((f) => f.name)).toEqual(["OPENFACTORY_HOME"]);
  });

  it("says why, each time", () => {
    for (const a of ALLOWED) expect(a.why.length, `${a.path} ${a.name}`).toBeGreaterThan(20);
  });

  it("is stale once the core stops reading the name", () => {
    const { stale } = check({ names: { ...names, removals: new Set() } });
    expect(stale).toEqual([
      "the core no longer reads OPENFACTORY_* (openfactory-environment is gone from its register): stop saying it in scripts/stage.bash",
    ]);
  });
});

describe("this repository", () => {
  it("says no name the core's guards refuse, and every allowed one is still said", () => {
    const { offenders, stale } = check();
    expect(offenders).toEqual([]);
    expect(stale).toEqual([]);
  });
});
