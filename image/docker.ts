// What the image's tests ask of Docker, and how they speak to a container of it. Raw `node:http`,
// not `fetch`: a test sets the Host itself and sends a path as written.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import http, { type IncomingHttpHeaders } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

export const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** A run whose failure is what the test is about: its exit status and everything it printed. */
export function dockerSays(...args: string[]) {
  const out = spawnSync("docker", args, { encoding: "utf8", timeout: 60_000 });
  return { status: out.status, said: `${out.stdout}${out.stderr}` };
}

export const logsOf = (container: string) => dockerSays("logs", container).said;

/** A stand-in for the core, answering on the network under the core's compose service name, `core`:
 *  a panel started with the image's defaults finds it only if they name that service. */
export function startCore(name: string, network: string) {
  const source = readFileSync(new URL("./stand-in-core.mjs", import.meta.url), "utf8");
  docker("run", "-d", "--name", name, "--network", network, "--network-alias", "core", "node:24-alpine", "node", "--input-type=module", "-e", source);
}

/** A panel container with a port of this machine's; returns the port. */
export function startPanel(name: string, image: string, ...args: string[]): number {
  docker("run", "-d", "--name", name, "-p", "127.0.0.1::8080", ...args, image);
  return Number(docker("port", name, "8080/tcp").split("\n")[0]!.split(":").pop());
}

export interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  text: string;
}

export function ask(port: number, path: string, init: { method?: string; headers?: Record<string, string>; body?: Buffer } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path, method: init.method ?? "GET", headers: init.headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const body = Buffer.concat(chunks);
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body, text: body.toString("utf8") });
      });
    });
    req.setTimeout(20_000, () => req.destroy(new Error(`no answer to ${path} within 20 s`)));
    req.on("error", reject);
    req.end(init.body);
  });
}

export async function until(what: string, ready: () => Promise<boolean>, ms = 30_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    if (await ready().catch(() => false)) return;
    if (Date.now() > deadline) throw new Error(`${what} did not happen within ${ms / 1000} s`);
    await delay(250);
  }
}
