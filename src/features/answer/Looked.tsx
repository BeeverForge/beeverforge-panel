// What was looked at before a production gate, from the server's `look`. Beside an ask, the server's
// note already says in the project's language whether a stage was verified, so only the address to
// follow is added. The release dialog shows no note, so it says the whole of it.
import type { GateLook } from "../../api/types";
import { Icon } from "../../ui/Icon";
import { linkOfLook } from "./gate";
import s from "./gateFacts.module.css";

export function Looked({ look, linkOnly = false }: { look: GateLook; linkOnly?: boolean }) {
  const { stage, url, verified } = look;
  // Only an absolute http(s) address is a link; anything else the project declared stays text.
  const href = linkOfLook(look);
  const link = href && (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {url}
      <span className={s.sr}> (opens in a new tab)</span>
    </a>
  );
  if (linkOnly)
    return (
      link && (
        <p className={s.line} data-look>
          <span className={s.looked}>
            Look at {stage}: {link}
          </span>
        </p>
      )
    );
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
              Look at {stage} at {link || url}
            </>
          ) : (
            `The project declares no address for ${stage}.`
          ))}
      </span>
    </p>
  );
}
