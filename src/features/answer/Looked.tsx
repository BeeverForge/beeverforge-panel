// What was looked at before a production gate: whether a stage was verified, and where a person
// looks. Said beside every ask for a release and in its dialog, from the server's `look`.
import type { GateLook } from "../../api/types";
import { Icon } from "../../ui/Icon";
import { safeHref } from "../../ui/safeHref";
import s from "./gateFacts.module.css";

export function Looked({ look }: { look: GateLook }) {
  const { stage, url, verified } = look;
  // Only an absolute http(s) address is a link; anything else the project declared stays text.
  const href = safeHref(url, { rooted: false });
  return (
    <p className={s.line} data-tone={verified === false ? "warn" : undefined} data-look>
      {typeof verified === "boolean" && <Icon name={verified ? "check" : "alert"} size={12} />}
      <span className={s.looked}>
        {verified === true && `${stage || "A stage"} was verified. `}
        {/* `null` claims neither: the run was recorded before the core kept which. */}
        {verified === false && "No stage was verified before this approval. "}
        {stage &&
          (url ? (
            <>
              Look at {stage} at{" "}
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {url}
                  <span className={s.sr}> (opens in a new tab)</span>
                </a>
              ) : (
                url
              )}
            </>
          ) : (
            `The project declares no address for ${stage}.`
          ))}
      </span>
    </p>
  );
}
