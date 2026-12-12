// What this browser's credential may be asked about, as the server says it (`/api/v1/whoami`).
// The core gives the product area `/api/product/…` and `/api/act/product_…`, lets a product
// credential read a board, and keeps every other route for the floor (`app._scope_of_path` at
// `contract/core-ref`). Asked of a product-only credential, each floor read is a 403, the engine
// stream is retried every 5 s, and the header says "offline" about a floor this person is not
// meant to see (#247). So nothing of the floor is asked until the server has said who this is.
import { useQuery } from "@tanstack/react-query";
import { q } from "./queries";
import type { WhoamiRead } from "./types";

export interface Scope {
  /** `whoami` has answered, or could not be read. */
  known: boolean;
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
   * refused (#64). A `whoami` that could not be read counts as unscoped, as the core's page took
   * it: a 401 is the sign-in's to answer, and the floor's reads raise it.
   */
  floor: boolean;
}

const UNKNOWN: Scope = { known: false, productOnly: false, noProduct: false, board: false, floor: false };

export function scopeOf(me: WhoamiRead | undefined, failed: boolean): Scope {
  if (!me) return failed ? { known: true, productOnly: false, noProduct: false, board: false, floor: true } : UNKNOWN;
  // `scopes: null` is unscoped, every ordinary token, and is not a list that lacks "floor".
  const scopes = me.scopes;
  const listed = Array.isArray(scopes);
  const productOnly = listed && scopes.includes("product") && !scopes.includes("floor");
  const noProduct = listed && !scopes.includes("product");
  return { known: true, productOnly, noProduct, board: noProduct && scopes.includes("floor"), floor: !productOnly };
}

export function useScope(): Scope {
  const me = useQuery(q.whoami());
  return scopeOf(me.data, me.isError);
}
