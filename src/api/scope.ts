// What this browser's credential may be asked about, as the server says it (`/api/v1/whoami`).
// The core gives the product area `/api/product/…` and `/api/act/product_…`, lets a product
// credential read a board, tells anybody what the server serves and what they may do, and keeps every
// other route for the floor (`app._scope_of_path` at `contract/core-ref`). Asked of a product-only
// credential, each floor read is a 403, the engine stream is retried every 5 s, and the header says
// "offline" about a floor this person is not meant to see (#247). So nothing of the floor is asked until
// the server has said who this is.
import { useQuery } from "@tanstack/react-query";
import { q } from "./queries";
import type { WhoamiRead } from "./types";

export interface Scope {
  /** `whoami` has answered. */
  known: boolean;
  /**
   * `whoami` could not be read, and nothing it answered stands. Neither kind of credential is guessed
   * at: the floor is not asked, no page but the board is opened, and the page says so, with a way to
   * ask again (#456). It stays so while it is asked again, so that what is on screen stays too.
   */
  unread: boolean;
  /** The credential is for the product area alone: the product room and a board, read only. */
  productOnly: boolean;
  /**
   * The product owner's area is refused it: a list of areas without `product`, a board credential
   * (`["floor"]`) or one scoped to no area (`[]`). Its product room is refused by name, and nothing
   * of the product area is asked for it (#249).
   */
  noProduct: boolean;
  /** It is a board credential: the floor, without the product area. */
  board: boolean;
  /**
   * Whether the floor is asked: once the credential is known, for any credential but a product-only
   * one. A credential scoped to no area is asked too, and the floor's own sentence says it was
   * refused (#64). Never on a `whoami` that could not be read, which the core's page took as
   * unscoped (#456): a 401 is the sign-in's to answer, and that read raises it itself.
   */
  floor: boolean;
}

const UNKNOWN: Scope = { known: false, unread: false, productOnly: false, noProduct: false, board: false, floor: false };

export function scopeOf(me: WhoamiRead | undefined, failed: boolean): Scope {
  if (!me) return failed ? { ...UNKNOWN, unread: true } : UNKNOWN;
  // `scopes: null` is unscoped, every ordinary token, and is not a list that lacks "floor".
  const scopes = me.scopes;
  const listed = Array.isArray(scopes);
  const productOnly = listed && scopes.includes("product") && !scopes.includes("floor");
  const noProduct = listed && !scopes.includes("product");
  return { known: true, unread: false, productOnly, noProduct, board: noProduct && scopes.includes("floor"), floor: !productOnly };
}

export function useScope(): Scope {
  const me = useQuery(q.whoami());
  // Counted, and not `isError` alone: asked again, a query with no answer goes back to pending and
  // forgets that it failed, and the page behind it would go back to its skeleton.
  return scopeOf(me.data, me.isError || me.errorUpdateCount > 0);
}
