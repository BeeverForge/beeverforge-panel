// A person who may do everything, for a test of a form or a drawer drawn on its own: who they are and
// what the server serves are already read, from a server that does not say what a person may do, which
// leaves every control offered (`useMay`). What is offered to whom is `BoardMay.test.tsx`'s.
import type { QueryClient } from "@tanstack/react-query";
import { keys } from "../api/queries";

export function mayDoAll(client: QueryClient): QueryClient {
  client.setQueryData(keys.whoami, { id: "t", scopes: null });
  client.setQueryData(keys.version, { version: "1", reads: [] });
  return client;
}