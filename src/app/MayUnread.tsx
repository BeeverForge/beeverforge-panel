// What this person may do could not be read: said once on the page, in its frame, for every control that
// asked (`useMay`), with a way to ask again (#330). A drawer says it as well: it is modal, and the frame
// is inert under it. A `whoami` that failed is `WhoUnread`'s to say, and is not said here too.
import { useState } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useScope } from "../api/scope";
import { isMayUnread, readMayAgain } from "../api/useMay";
import { Button, Note } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { useFailure } from "./AskingAgain";
import s from "./shell.module.css";

export function MayUnread({ frame = false }: { /** In the page's frame, beside what it says of its other reads, and not in a drawer. */ frame?: boolean }) {
  const client = useQueryClient();
  const { known } = useScope();
  const unread = useFailure((query) => (isMayUnread(query) ? query.queryHash : null));
  const why = useFailure((query) => (isMayUnread(query) && query.state.error ? query.state.error.message : null));
  const asking = useIsFetching({ predicate: isMayUnread }) > 0;
  // Asked again, the read forgets why it failed: what was said stays said until there is an answer.
  const [said, setSaid] = useState(why);
  if (why !== null && why !== said) setSaid(why);
  if (!known || unread === null) return null;
  const body = (
    <>
      <p>What you may do could not be read{said ? ` (${said})` : ""}, so what depends on it is not offered until it is read again.</p>
      <Button size="sm" tier="quiet" icon="refresh" onClick={() => void readMayAgain(client)} busy={asking}>
        Read what you may do again
      </Button>
    </>
  );
  if (!frame)
    return (
      <Note tone="alarm" icon="alert">
        {body}
      </Note>
    );
  return (
    <div className={s.asking} role="status">
      <Icon name="alert" size={15} />
      <div className={s.askingSaid}>{body}</div>
    </div>
  );
}
