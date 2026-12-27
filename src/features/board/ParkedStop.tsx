// What the stop of a parked card means, and what this viewer may do about it, in the read-only
// board's drawer (core #482). A product credential reads the board and does not write it, so
// nothing here is a control: the server's sentence of what the stop means (`parked.line`, in the
// viewer's register, never the tech lead's triage, ADR-0052 D10), the server's sentence of what
// they may do (`parked.may`), and a link to the card in the product room, where a product admin
// answers it. The card is read through `product_board`, the product side's own read of it.
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { act } from "../../api/actions";
import { AskAgain } from "./AskAgain";
import s from "./board.module.css";

interface StopCard {
  readable?: boolean;
  parked?: ParkedView;
}

interface ParkedView {
  line?: string;
  may?: string;
  /** The link's words ("Open it on the product page"), in the project's language. */
  open?: string;
}

export function ParkedStop({ project, cardRef }: { project: string; cardRef: string }) {
  const read = useQuery({
    queryKey: ["product-act", "product_board", project, { card: cardRef }],
    // An answer without the card is a read that told nothing, which React Query would call an error
    // with no sentence: it is said plainly, as the product room says it.
    queryFn: async () => ((await act("product_board", { project, card: cardRef }, { reads: true })).data?.card as StopCard | undefined) ?? { readable: false },
  });
  if (read.isPending) return null;
  const none = "Whether this card is stopped could not be read just now.";
  if (read.data?.readable === false) return <p className={s.sub}>{none}</p>;
  if (read.isError)
    return (
      <p className={s.sub}>
        {read.error instanceof Error && read.error.message ? read.error.message : none}
        <AskAgain read={read} />
      </p>
    );
  const p = read.data?.parked;
  if (!p?.line) return null;
  return (
    <div className={s.parkedStop} data-parked>
      <p>{p.line}</p>
      {p.may && <p data-parked-may>{p.may}</p>}
      <p>
        <Link to="/p/$project/product" params={{ project }} search={{ card: cardRef }} data-parked-open>
          {p.open || "Open it in the product owner's room"}
        </Link>
      </p>
    </div>
  );
}
