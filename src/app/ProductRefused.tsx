// The product owner's room, refused by name to a credential whose area it is not (#249): a board
// credential, or one scoped to no area. Each of the room's sections would be a 403 of its own, so
// none is asked; the page says what this credential is, what would open the room, and, for a board
// credential, the board it may open instead. The core's page said the same (`refuseTheProductPage`).
import { Link } from "@tanstack/react-router";
import { Note } from "../ui/Button";

export function ProductRefused({ project, board }: { project: string | undefined; board: boolean }) {
  return (
    <div style={{ maxWidth: 720, marginTop: 24 }}>
      <Note icon="alert">
        This credential {board ? "is for the board" : "is scoped to no area"}, and the product owner's page is refused to it: it needs a product credential, or the
        administrator's.
        {board && project && (
          <>
            {" "}
            <Link to="/p/$project/board" params={{ project }}>
              Open the board of {project}
            </Link>
            .
          </>
        )}
        {board && !project && (
          <>
            {" "}
            <Link to="/">Choose a board on the floor</Link>.
          </>
        )}
      </Note>
    </div>
  );
}
