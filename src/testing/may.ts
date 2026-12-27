// Whoever a test signs in: somebody, on a core from before it answered what a person may do
// (`/api/v1/may`), so everything is offered and the server refuses what is pressed. Put in the cache, so
// it is known from the first draw. What each answer of the server offers is held by the tests named *May*.
import type { QueryClient } from "@tanstack/react-query";
import { keys } from "../api/queries";

export function mayDoAll(client: QueryClient): QueryClient {
  client.setQueryData(keys.whoami, { id: "tester", known: true, scopes: null, logout: null });
  client.setQueryData(keys.version, { version: "1" });
  return client;
}
