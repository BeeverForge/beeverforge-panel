// What a message of the product conversation says in its bubble, as the core's page says it
// (`panel.html::pvMsg`): a reply's closing sign-off that names the role is not repeated, because the
// bubble already says who wrote it; and a message of files alone, whose words the server records as
// the files' names in brackets, shows the files and not those words.

/** A reply without its closing "- Name" line, when the name is the role's own. */
export function withoutSignOff(text: string, agent: string): string {
  if (!agent) return text;
  const name = agent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`\\n+\\s*[\\u2014\\u2013-]\\s*${name}\\s*$`), "");
}

/** Whether the words are only the placeholder the server records for files sent without any. */
export function isFilesPlaceholder(text: string, files: { name?: string }[] | undefined): boolean {
  if (!files?.length) return false;
  return text.trim() === files.map((f) => `[${f.name}]`).join(" ");
}
