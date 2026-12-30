// What this person is on the line on screen (#339): why its pages may offer them little, said once, in
// the bar those pages share. The words are the server's own, in its order. Its vocabulary has none for a
// role yet, so a role goes by its name, and nothing here says what one may do.
import { useRoles } from "../api/useMay";
import { Chip } from "../ui/Button";
import { capitalise } from "../ui/text";
import s from "./linebar.module.css";

/** Asks what `RoleChip` draws. Keyed by its line, so that one whose answer failed on the way is not asked again by coming
 *  to it, and apart from the chip, or an answer that failed while the chip only drew was asked again. */
export function AskRole({ line }: { line: string }) {
  useRoles(line);
  return null;
}

/** Draws what is known, and asks nothing. */
export function RoleChip({ line }: { line: string }) {
  const roles = useRoles(line, false);
  if (!roles) return null;
  const said = roles.map(capitalise).join(" · ");
  return (
    <span className={s.role} data-testid="your-role">
      {/* The title has what a narrow bar cuts. */}
      <Chip title={`Your role on ${line}: ${said}`}>
        <span className="sr-only">Your role on {line}: </span>
        <span className={s.roles}>{said}</span>
      </Chip>
    </span>
  );
}
