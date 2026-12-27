// What the tech lead proposes to do, as the one button that does it: which action, on which card,
// with what, all above the button. Approving an `adjust` without reading its instruction is
// approving a blank cheque (#170), so every parameter the proposal carries is drawn, each with what
// the server says it is. Which action, on which card, and why a proposal can no longer be pressed
// are the server's to say; this paints them (#68).
import type { StagedSuggestion } from "../../api/types";
import { Refused } from "../../app/Refused";
import { Button } from "../../ui/Button";
import { Markdown } from "../../ui/Markdown";
import s from "./line.module.css";

/** A long word in a parameter wraps. */
const WRAP = { overflowWrap: "anywhere" } as const;

/** Why a proposal is shown and not offered (`messages.staged`). A button that silently stops
 *  working teaches the same wrong lesson as one that vanishes on a refresh, so each reason is a
 *  sentence, and the one that can be remedied says how. */
function retired(reason: string): string {
  switch (reason) {
    case "answered":
      return "Already carried out.";
    case "expired":
      return "This proposal expired — ask again so the tech lead looks at the floor as it is now.";
    default:
      return `This proposal is closed (${reason}) — ask again to get a current one.`;
  }
}

/** `offered`: whether this person may run what it proposes (#334). For anybody else it is there to be read.
 *  `refused` is what its approval ended in, kept under it whether it is offered or not. */
export function Proposal({ suggestion: sg, offered, busy, refused, onApprove }: { suggestion: StagedSuggestion; offered: boolean; busy: boolean; refused?: unknown; onApprove: (token: string) => void }) {
  // Every entry the proposal carries, in the order it was sent: an instruction is one of them.
  const params = Object.entries(sg.params ?? {});
  return (
    <div className={s.proposal}>
      <p className={s.proposes}>
        It proposes: <b>{sg.action}</b>
        {sg.issue ? ` #${sg.issue}` : ""}
      </p>
      {params.length > 0 && (
        <dl className={s.params} aria-label="What it will do">
          {params.map(([key, value]) => {
            // What this parameter is, from the catalogue row: the server's description, never ours.
            const what = sg.labels?.[key];
            return (
              <div key={key}>
                <dt>{key}</dt>
                <dd>
                  <div style={WRAP}>
                    <Markdown breaks starBold compact>
                      {String(value)}
                    </Markdown>
                  </div>
                  {what ? <small>{what}</small> : null}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {sg.live === false ? (
        <p className={s.quiet}>{retired(sg.reason ?? "")}</p>
      ) : offered ? (
        <div className={s.askRow}>
          <Button size="sm" tier="primary" icon="play" busy={busy} onClick={() => onApprove(sg.token ?? "")}>
            Do it
          </Button>
        </div>
      ) : null}
      <Refused error={refused} />
    </div>
  );
}
