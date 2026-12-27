// The way to ask again for what nobody answered (#344), where a drawer is over the page's own
// (`AskingAgain`): the page under an open drawer cannot be pressed.
import type { UseQueryResult } from "@tanstack/react-query";
import { Unanswered } from "../../api/http";
import { Button } from "../../ui/Button";

export function AskAgain({ read }: { read: UseQueryResult<unknown> }) {
  if (!(read.error instanceof Unanswered)) return null;
  return (
    <>
      {" "}
      <Button size="sm" busy={read.isFetching} onClick={() => void read.refetch()}>
        Ask again
      </Button>
    </>
  );
}
