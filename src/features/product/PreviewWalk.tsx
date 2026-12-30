// The preview link the product role sends (`/p/<p>/preview/<ref>`, the core's #405 and #444)
// walks the person into the change's running preview: a navigation of this tab, not a popup, to
// the address the server gives this person now (a preview's address carries a key minted for who
// asks). When the preview is not up, or cannot be read, the card is open in the room below this,
// and this says why, in the preview's own words.
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOffers } from "../../api/offers";
import { q } from "../../api/queries";
import { previewUnit } from "../board/previewUnit";
import { tryAddress } from "../board/tryAddress";
import { Note } from "../../ui/Button";
import { leave } from "./leave";
import s from "./product.module.css";

interface Walk {
  project: string;
  card: string;
}

/** Where the deployment offers no previews, the link opens the card and says no more (#364). */
export const PreviewWalk = (to: Walk) => (useOffers().offers("preview") ? <WalkIn {...to} /> : null);

function WalkIn({ project, card }: Walk) {
  const { said: drawn } = useOffers();
  const read = useQuery({ ...q.preview(project, previewUnit(card)), staleTime: 0 });
  const p = read.data;
  // The address "Try it" opens on the board: the first service, in the server's order (#417).
  const to = tryAddress(p);
  // Up, with an address the walk may not follow.
  const address = Boolean(p?.live && p.services?.some((x) => x.url));
  useEffect(() => {
    if (to) leave(to);
  }, [to]);

  if (read.isPending) {
    return (
      <p className={s.sub} role="status">
        Reading the preview of #{card}…
      </p>
    );
  }
  if (to) {
    return (
      <p className={s.sub} role="status">
        Opening the preview of #{card}…
      </p>
    );
  }
  if (!p) {
    return (
      <Note tone="alarm" icon="alert">
        The preview of #{card} could not be read, so it was not opened: {read.error instanceof Error && read.error.message ? read.error.message : "the server did not say why"}. The card is below.
      </Note>
    );
  }
  const said = [p.headline, p.why && drawn(p.why)].filter(Boolean).join(" — ");
  return (
    <Note icon="alert">
      {address
        ? `The preview of #${card} is up, but its address is not a web address, so it was not opened.`
        : `The preview of #${card} is not running, so it was not opened${said ? `: ${said}` : ""}.`}{" "}
      The card is below.
    </Note>
  );
}
