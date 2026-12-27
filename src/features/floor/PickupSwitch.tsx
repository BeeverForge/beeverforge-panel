// Whether a line picks cards up, on the floor and on the line's own page, and the switch that changes it
// for whoever may (#332). The state is everybody's to read, so the switch is drawn for everybody: one
// that may not be turned stays in its place and says why, and so does one nobody has answered about yet.
import * as Switch from "@radix-ui/react-switch";
import { useMay, type May } from "../../api/useMay";
import { uiStyles } from "../../ui/Button";
import { useReason } from "../../ui/useReason";
import { usePickup } from "../answer/useAnswer";

function whyNot(may: May): string | undefined {
  if (may.state === "allowed") return undefined;
  if (may.state === "refused") return may.why ?? "The server does not let you change this line's pickup.";
  // The page says once what failed, with the way to ask again (`MayUnread`).
  return may.state === "failed" ? "Pickup cannot be changed here until what you may do is read again." : "Reading whether you may change this line's pickup.";
}

export function PickupSwitch({ project, enabled, title, className }: { project: string; /** Undefined where it is not known, which is never "on". */ enabled: boolean | undefined; title?: string; className?: string }) {
  const pickup = usePickup();
  const may = useMay(project, "enable");
  const known = enabled !== undefined;
  const reason = useReason(known ? whyNot(may) : undefined);
  return (
    <>
      <label className={className} title={title}>
        <Switch.Root
          className={uiStyles.switch}
          checked={enabled === true}
          disabled={!known}
          // Not disabled while it is asked: the focus it holds would be lost, and a refusal gives it none back.
          onCheckedChange={(enabled) => pickup.isPending || pickup.mutate({ project, enabled })}
          aria-label={`Pickup for ${project}${known ? "" : " is unknown"}`}
          aria-busy={pickup.isPending || (known && may.state === "unknown") || undefined}
          {...reason.props}
        >
          <Switch.Thumb className={uiStyles.thumb} />
        </Switch.Root>
        <span>{!known ? "Pickup unknown" : enabled ? "Pickup on" : "Pickup off"}</span>
      </label>
      {reason.said}
    </>
  );
}
