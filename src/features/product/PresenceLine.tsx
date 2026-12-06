import type { Presence } from "../../live/productSocket";
import s from "./product.module.css";

/** What the head of the conversation says about the role: one wording and one `data-state` per state. */
export function PresenceLine({ presence, agent }: { presence: Presence; agent: string }) {
  const queued = presence.state !== "idle" && presence.state !== "offline" && presence.state !== "connecting" && presence.ahead > 0;
  let state: string = presence.state;
  let text = "";
  if (presence.state === "connecting") text = "connecting…";
  else if (presence.state === "offline") text = `${agent} is unreachable`;
  else if (queued) {
    state = "queued";
    text = `In the queue: ${presence.ahead} ahead of you`;
  } else if (presence.state === "answering") text = `${agent} is answering`;
  else if (presence.state === "thinking") text = `${agent} is ${presence.stage ?? "thinking"}`;
  return (
    <span className={s.presence} data-state={state} role="status">
      {text}
    </span>
  );
}
