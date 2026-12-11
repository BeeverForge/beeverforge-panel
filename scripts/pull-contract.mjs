// Copies the core's API contract at one commit into contract/, and records the commit in
// contract/core-ref. The argument may be a commit, a tag or a branch; what is recorded is always the
// commit it resolved to, so the copy can be repeated.
//
//   npm run contract:pull -- [ref]     (default: main)
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CORE = "BeeverForge/beeverforge-oss";
const FILES = {
  "openapi.json": "docs/reference/openapi.json",
  "events.schema.json": "docs/reference/events.schema.json",
  "vocabulary.json": "docs/reference/vocabulary.json",
  // The core's guards whose names `scripts/names.ts` holds this repository to (#17): their lists,
  // patterns and the route and host they hold absent. And the register of the old names the core
  // still reads, which says when each stops being read.
  "names/test_the_panel_names_no_vendor.py": "tests/test_the_panel_names_no_vendor.py",
  "names/test_the_core_names_no_vendor.py": "tests/test_the_core_names_no_vendor.py",
  "names/test_new_code_says_no_openfactory_name.py": "tests/test_new_code_says_no_openfactory_name.py",
  "names/test_the_namespace_is_the_products_name.py": "tests/test_the_namespace_is_the_products_name.py",
  "names/test_public_core_names_no_forge.py": "tests/test_public_core_names_no_forge.py",
  "names/test_a_local_deployment_names_no_vendor.py": "tests/test_a_local_deployment_names_no_vendor.py",
  "names/deprecations.py": "beeverforge/deprecations.py",
  // The core's guard that the page speaks English, whose Portuguese words `scripts/one-language.ts`
  // holds this repository's screens to (#14).
  "names/test_the_panel_speaks_one_language.py": "tests/test_the_panel_speaks_one_language.py",
  // The handles the core reads as naming the product role in a room (`HANDLES`): the product room
  // writes one in front of a room message, and reads them as already naming it (#16).
  "product/addressing.py": "beeverforge/product/addressing.py",
};

const here = dirname(fileURLToPath(import.meta.url));
const contract = resolve(here, "../contract");
const ref = process.argv[2] ?? "main";

async function get(url, accept) {
  const res = await fetch(url, { headers: { accept, "user-agent": "beeverforge-panel" } });
  if (!res.ok) {
    console.error(`could not read ${url}: ${res.status} ${res.statusText}`);
    process.exit(1);
  }
  return res;
}

const commit = await (
  await get(`https://api.github.com/repos/${CORE}/commits/${encodeURIComponent(ref)}`, "application/vnd.github.sha")
).text();
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error(`the core's ${ref} did not resolve to a commit: ${commit.slice(0, 80)}`);
  process.exit(1);
}

for (const [name, path] of Object.entries(FILES)) {
  const body = Buffer.from(
    await (await get(`https://raw.githubusercontent.com/${CORE}/${commit}/${path}`, "*/*")).arrayBuffer(),
  );
  await mkdir(dirname(resolve(contract, name)), { recursive: true });
  await writeFile(resolve(contract, name), body);
  console.log(`contract/${name} <- ${path} at ${commit.slice(0, 12)}`);
}
await writeFile(resolve(contract, "core-ref"), `${commit}\n`);
console.log(`contract/core-ref = ${commit}`);
