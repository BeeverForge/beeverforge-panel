// The Summary table of docs/PARITY.md, counted from the area tables below it (#295). The counts were
// written by hand: every pull request that moved a row edited them, each merge put the others into
// conflict there, and a row could be added without being counted.
//
//   node scripts/parity-summary.ts           fails when the file's Summary is not what its tables come to
//   node scripts/parity-summary.ts --write   writes it
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const OUTCOMES = ["same", "changed", "partial", "missing", "unclear"] as const;
type Outcome = (typeof OUTCOMES)[number];
export type Area = { name: string; rows: { id: string; outcome: Outcome }[] };

/** The cells of a table's line. An escaped pipe is text inside a cell, in code too, and ends none. */
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());

/** A line git leaves in a file it could not merge. `|||||||`, of the diff3 style, is no row of a table. */
const MARKER = /^(<{7}|\|{7}|={7}|>{7})( |$)/;

/** Every area, with the rows of its table. An area is a `## X. Name` section, and its table the one
 *  whose first column is `ID`: the core's guard tests are listed further down, in tables of files, and
 *  are no capability. What cannot be counted is refused by name, never left out of the count. */
export function areas(markdown: string): Area[] {
  const found: Area[] = [];
  let area: Area | null = null;
  let header: string[] | null = null;
  const seen = new Set<string>();
  for (const line of markdown.split(/\r?\n/)) {
    if (/^#{1,2} /.test(line)) {
      const name = /^## ([A-Z]\. .+)$/.exec(line)?.[1]?.trim();
      area = name ? { name, rows: [] } : null;
      if (area) found.push(area);
    }
    if (area && MARKER.test(line)) throw new Error(`docs/PARITY.md: a merge conflict is left in ${area.name}: its rows are counted once it is resolved`);
    if (!line.startsWith("|")) {
      header = null;
      continue;
    }
    if (!area) continue;
    const row = cells(line);
    if (!header) {
      if (/^[A-Z]\d+$/.test(row[0]!)) throw new Error(`docs/PARITY.md: row ${row[0]} is cut off from its table by the line above it`);
      header = row;
      continue;
    }
    if (header[0] !== "ID" || row.every((c) => /^:?-+:?$/.test(c))) continue;
    const id = row[0]!;
    if (row.length !== header.length) throw new Error(`docs/PARITY.md: row ${id} has ${row.length} cells and its table ${header.length}: write a pipe inside a cell as \\|`);
    if (!new RegExp(`^${area.name[0]}\\d+$`).test(id)) throw new Error(`docs/PARITY.md: "${id}" is not a row of area ${area.name}`);
    if (seen.has(id)) throw new Error(`docs/PARITY.md: two rows are called ${id}`);
    seen.add(id);
    const outcome = row[header.indexOf("Outcome")] as Outcome;
    if (!OUTCOMES.includes(outcome)) throw new Error(`docs/PARITY.md: row ${id} has the outcome "${outcome}", which is none of ${OUTCOMES.join(", ")}`);
    area.rows.push({ id, outcome });
  }
  const empty = found.filter((a) => !a.rows.length).map((a) => a.name);
  if (!found.length || empty.length) throw new Error(`docs/PARITY.md: no row was read ${empty.length ? `in ${empty.join(", ")}` : "in any area"}`);
  return found;
}

/** The Summary table, as Markdown. */
export function summary(list: Area[]): string {
  const counts = (rows: Area["rows"]) => [rows.length, ...OUTCOMES.map((o) => rows.filter((r) => r.outcome === o).length)];
  const line = (row: (string | number)[]) => `| ${row.join(" | ")} |`;
  return [
    line(["area", "rows", ...OUTCOMES]),
    `|${"---|".repeat(OUTCOMES.length + 2)}`,
    ...list.map((a) => line([a.name, ...counts(a.rows)])),
    line(["All", ...counts(list.flatMap((a) => a.rows))].map((c) => `**${c}**`)),
  ].join("\n");
}

/** The document with its Summary counted again, and nothing else of it touched. EVERY line of a table in
 *  that section goes, and git's markers with them: a conflict there is two tables of old counts, and one
 *  of them left standing would be read as a count. Words in conflict are not this script's to choose. */
export function counted(markdown: string): string {
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(eol);
  const from = lines.indexOf("## Summary") + 1;
  const next = lines.findIndex((l, i) => i >= from && /^#{1,2} /.test(l));
  const section = lines.slice(from, next < 0 ? undefined : next);
  const at = section.findIndex((l) => l.startsWith("|") && !MARKER.test(l));
  if (!from || at < 0) throw new Error("docs/PARITY.md has no table under its Summary heading");
  let conflict = false;
  const kept = (l: string) => {
    if (/^<{7}/.test(l)) conflict = true;
    else if (/^>{7}/.test(l)) conflict = false;
    else if (conflict && l && !l.startsWith("|") && !MARKER.test(l)) throw new Error(`docs/PARITY.md: the words of the Summary are in conflict ("${l.slice(0, 60)}"): settle them first, and leave its table to this script`);
    return !l.startsWith("|") && !MARKER.test(l);
  };
  const before = section.slice(0, at).filter(kept);
  const after = section.slice(at).filter(kept);
  return [...lines.slice(0, from), ...before, ...summary(areas(markdown)).split("\n"), ...after, ...lines.slice(from + section.length)].join(eol);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(import.meta.dirname, "..", "docs", "PARITY.md");
  const markdown = readFileSync(file, "utf8");
  const fresh = counted(markdown);
  if (process.argv.includes("--write")) writeFileSync(file, fresh);
  else if (fresh !== markdown) {
    console.error("docs/PARITY.md: the Summary is not what the area tables come to: run node scripts/parity-summary.ts --write");
    process.exit(1);
  }
  console.log(summary(areas(fresh)));
}
