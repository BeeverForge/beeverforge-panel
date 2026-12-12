// The links a card's thread and the product role carry: `/p/<p>/card/<ref>`, `/p/<p>/pr/<ref>` and
// `/p/<p>/preview/<ref>`. Where one opens depends on who follows it, which the address cannot say,
// so it is decided once the server has said who this is (the shell draws no page before):
// - a credential that may read the floor gets the board's drawer, as these addresses always opened;
// - a credential for the product area alone is the person the product role sends them to, the one
//   who asked for the change (#248, the core's #444). Its board is read only, so a card or preview
//   link opens the product room of `<p>`, never another product's, with the card open on its Cards
//   tab, where what that person may do to a card is; a preview link also walks into the running
//   preview from there. A pull request is the floor's, so its link opens the room of `<p>`.
import { Navigate, useParams } from "@tanstack/react-router";
import { useScope } from "../api/scope";

export function LinkLanding({ kind }: { kind: "card" | "pr" | "preview" }) {
  const { project, ref } = useParams({ strict: false }) as { project: string; ref: string };
  const scope = useScope();
  if (!scope.known) return null;
  if (scope.productOnly) {
    return <Navigate to="/p/$project/product" params={{ project }} search={kind === "pr" ? {} : { card: ref, preview: kind === "preview" || undefined }} replace />;
  }
  return <Navigate to="/p/$project/board" params={{ project }} search={kind === "pr" ? { pr: ref } : { card: ref, preview: kind === "preview" || undefined }} replace />;
}
