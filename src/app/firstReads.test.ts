import { afterEach, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { keys } from "../api/queries";
import { firstReads } from "./firstReads";

const asked: string[] = [];
/** A server that knows this person, or that answers `whoami` with a refusal. */
function serve(who: object | null) {
  asked.length = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(String(url));
    if (String(url) === "/api/v1/whoami" && !who) return new Response(JSON.stringify({ detail: "no" }), { status: 500 });
    return new Response(JSON.stringify(String(url) === "/api/v1/whoami" ? who : { version: "1", reads: ["may"] }), { headers: { "content-type": "application/json" } });
  });
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}
afterEach(() => vi.unstubAllGlobals());

it("asks who this is and then what the server serves, before anything is drawn (#318)", async () => {
  const client = serve({ id: "ana", scopes: null });
  await firstReads(client);
  expect(asked).toEqual(["/api/v1/whoami", "/api/v1/version"]);
  expect(client.getQueryData(keys.version)).toMatchObject({ reads: ["may"] });
});

it("keeps what it read for a credential for the product area alone where the pages look for it", async () => {
  const client = serve({ id: "rita", scopes: ["product"] });
  await firstReads(client);
  expect(client.getQueryData([...keys.version, "product"])).toMatchObject({ reads: ["may"] });
  expect(client.getQueryData(keys.version)).toBeUndefined();
});

it("asks nothing more of a server that did not say who this is", async () => {
  await firstReads(serve(null));
  expect(asked).toEqual(["/api/v1/whoami"]);
});
