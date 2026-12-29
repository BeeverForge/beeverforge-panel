// What every page asks first, asked as the panel starts and not once a page is drawn.
import type { QueryClient } from "@tanstack/react-query";
import { keys, q } from "../api/queries";
import { scopeOf } from "../api/scope";

/** Who this is, which decides what the page asks (#247), and then what the server serves, which decides whether
 *  it can be asked what this person may do (`useMay`). A page that waits for that answer, as the product room's
 *  message box does, had asked the two one after the other, behind every other read of the page (#318). */
export async function firstReads(client: QueryClient) {
  await client.prefetchQuery(q.whoami());
  const { known, productOnly } = scopeOf(client.getQueryData(keys.whoami), false);
  if (known) await client.prefetchQuery(q.version({ productOnly }));
}
