// A re-read that failed while an earlier read is still on screen: said with the reason, over what
// was last read. React renders the reason as text, so it is never taken for markup.
import type { UseQueryResult } from "@tanstack/react-query";
import { Note } from "../../ui/Button";
import { AskAgain } from "./AskAgain";

export function RereadNote({ read, what }: { read: UseQueryResult<unknown>; what: string }) {
  if (!read.isError || read.data === undefined) return null;
  const why = read.error instanceof Error ? read.error.message : "it did not say why";
  return (
    <Note tone="alarm" icon="alert">
      The {what} could not be read just now — what is shown is what was last read, and it may have changed ({why}).<AskAgain read={read} />
    </Note>
  );
}
