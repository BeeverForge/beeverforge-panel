// @vitest-environment node
// The stage's wait for the panel and the core behind it (scripts/ready.ts).
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { ready } from "./ready.ts";

let server: Server | undefined;
let asked = 0;

async function serve(answer: RequestListener): Promise<string> {
  asked = 0;
  server = createServer((req, res) => {
    asked += 1;
    void answer(req, res);
  });
  await new Promise<void>((up) => server!.listen(0, "127.0.0.1", up));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((down) => (server ? server.close(down) : down(undefined)));
  server = undefined;
});

describe("a server that is starting", () => {
  // Slower than the two seconds a request was given, as the core's list of projects is on a slow runner.
  it("is given time to answer its first request, and is not asked again meanwhile", async () => {
    const url = await serve((_req, res) => void setTimeout(() => res.end("[]"), 2_300));
    await ready("the core", url, undefined, { within: 4_500 });
    expect(asked).toBe(1);
  });

  it("is asked again while it answers that it is not ready", async () => {
    const url = await serve((_req, res) => void res.writeHead(asked < 3 ? 502 : 200).end());
    await ready("the core", url, undefined, { pause: 1 });
    expect(asked).toBe(3);
  });

  it("is given up on when the time is over, though a request is still open", async () => {
    const url = await serve(() => {});
    await expect(ready("the core", url, undefined, { within: 200, pause: 1 })).rejects.toThrow(`the core did not answer at ${url} within 0.2 seconds`);
  });

  it("is not waited for once its process is gone", async () => {
    const url = await serve((_req, res) => void res.writeHead(502).end());
    await expect(ready("the core", url, { exitCode: 1, signalCode: null })).rejects.toThrow("the core exited before it was ready");
    expect(asked).toBe(0);
  });
});