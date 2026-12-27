// Who this browser is could not be read: said where the page would be, or on what is drawn without it
// (the board, a drawer), with a way to ask again (#302, #456). `so` is what follows from it there.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { q } from "../api/queries";
import { useScope } from "../api/scope";
import { Button, Note } from "../ui/Button";

export function WhoUnread({ so }: { so: string }) {
  const me = useQuery(q.whoami());
  const { unread } = useScope();
  const why = me.isError ? (me.error instanceof Error ? me.error.message : "it did not say why") : undefined;
  // Asked again, the query forgets why it failed: what was said stays said until there is an answer.
  const [said, setSaid] = useState(why);
  if (why !== undefined && why !== said) setSaid(why);
  if (!unread) return null;
  return (
    <Note tone="alarm" icon="alert">
      <p>
        Who you are could not be read{said ? ` (${said})` : ""}, {so}
      </p>
      <Button size="sm" tier="quiet" icon="refresh" onClick={() => void me.refetch()} busy={me.isFetching}>
        Read who you are again
      </Button>
    </Note>
  );
}
