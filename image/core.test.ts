// What is the core's goes to the core as it arrived, and comes back as the core said it
// (BeeverForge/beeverforge-panel#8, the core's ADR-0059 D4).
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import type { Duplex } from "node:stream";
import { describe, expect, inject, it } from "vitest";
import { ask, docker, dockerSays, logsOf, startCore, until } from "./docker.ts";

const port = inject("port");
interface Said {
  method: string;
  url: string;
  headers: string[];
  bytes: number;
  sha256: string;
}
const said = async (path: string, init?: Parameters<typeof ask>[2]) => JSON.parse((await ask(port, path, init)).text) as Said;
/** The headers the core received, by lower-cased name, without the one that describes the last hop. */
const received = (raw: string[]) => {
  const out: Record<string, string> = {};
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i]!.toLowerCase();
    if (name !== "connection") out[name] = out[name] === undefined ? raw[i + 1]! : `${out[name]}, ${raw[i + 1]!}`;
  }
  return out;
};

describe("a path that is not a page's", () => {
  it.each([
    "/api/v1/projects",
    "/api/v1/vocabulary",
    "/api/jobs/a%2Fb/12/events?after=%20a&x=1",
    "/api/product/acme/documents/file/a/./b/../c.md",
    "//api//v1",
    "/auth/login?next=%2Fp%2Facme",
    "/auth/callback?code=abc&state=x%2By",
    "/__beeverforge_preview/enter?t=k",
    "/healthz",
    "/readyz",
    "/index.html",
    "/assets",
    "/auth",
    "/p",
    "/p/acme/settings",
    "/logs/acme/12/more",
    "/product/acme/more",
    "/boards",
    "/favicon.ico",
  ])("reaches the core as written: %s", async (path) => {
    const answer = await ask(port, path);
    expect(answer.headers["x-stand-in"]).toBe("core");
    expect((JSON.parse(answer.text) as Said).url).toBe(path);
  });

  it("keeps its method and every byte of its body, past nginx's own limit", async () => {
    const body = randomBytes(3 * 1024 * 1024);
    const got = await said("/api/product/acme/attachments?room=0", { method: "POST", headers: { "content-type": "application/octet-stream", "content-length": String(body.length) }, body });
    expect(got).toMatchObject({ method: "POST", bytes: body.length, sha256: createHash("sha256").update(body).digest("hex") });
  });

  it("carries the Host and the scheme as received, every other header, and none of the image's own", async () => {
    const sent = {
      host: "panel.example.com:8443",
      "x-forwarded-proto": "https",
      authorization: "Bearer a-token",
      cookie: `__Host-beeverforge_token=${"t".repeat(20_000)}`,
      "x_with_underscores": "kept",
    };
    expect(received((await said("/api/v1/whoami", { headers: sent })).headers)).toEqual(sent);
  });

  // A request line may name a host of its own (absolute form, as one sends to a proxy). nginx picks a
  // server by it, but the only place this image sends a request is the core: the address is never
  // the request's to choose (#13).
  it.each(["http://elsewhere.example/api/v1/whoami", "http://169.254.169.254/latest/meta-data/", "http://web--acme--12.preview.localhost/api/v1/whoami"])(
    "reaches only the core when its request line names %s",
    async (target) => {
      const answer = await ask(port, target, { headers: { host: "localhost:8787" } });
      expect(answer.headers["x-stand-in"], "answered by something other than the core").toBe("core");
      expect((JSON.parse(answer.text) as Said).url).toBe(new URL(target).pathname);
    },
  );

  it("adds no scheme where none was said", async () => {
    expect(received((await said("/api/v1/whoami", { headers: { host: "localhost:8787" } })).headers)).toEqual({ host: "localhost:8787" });
  });

  it("gets the core's redirect and its large sign-in cookie back", async () => {
    expect((await ask(port, "/auth/elsewhere")).headers.location).toBe("http://core:8787/next?a=1");
    const login = await ask(port, "/auth/big-cookie");
    expect(login.status).toBe(303);
    expect(login.headers["set-cookie"]?.[0]).toContain("t".repeat(12000));
  });

  it("gets the core's answers as they are, a header that would steer the image included", async () => {
    expect((await ask(port, "/api/accel")).text).toBe("the core's own");
    expect(await ask(port, "/api/bad-gateway")).toMatchObject({ status: 502, text: "the core's own 502" });
  });

  it("streams each frame while the answer is still open", async () => {
    const frames = await new Promise<string>((resolve, reject) => {
      let text = "";
      // Asked as a browser asks, compression offered.
      const req = http.get({ host: "127.0.0.1", port, path: "/api/temporal/stream", agent: false, headers: { "accept-encoding": "gzip, deflate, br" } }, (res) => {
        res.on("data", (data: Buffer) => {
          text += data.toString();
          if (!text.includes("second\n\n")) return;
          resolve(text);
          req.destroy();
        });
      });
      req.setTimeout(10_000, () => req.destroy(new Error(`a frame was held back: only ${JSON.stringify(text)} came`)));
      req.on("error", reject);
    });
    expect(frames).toBe("data: first\n\ndata: second\n\n");
  });

  /** Upgrades a connection and returns what the core received, then what a frame sent comes back as. */
  const socket = (path: string, upgrade: string) =>
    new Promise<{ status: number; core?: Said; echo?: string }>((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, path, agent: false, headers: { host: "panel.example.com", connection: "Upgrade", upgrade } });
      req.on("upgrade", (_res, duplex: Duplex, head: Buffer) => {
        let text = head.toString();
        let sent = false;
        const read = () => {
          const [line, ...rest] = text.split("\n");
          if (!rest.length) return;
          if (!sent) duplex.write("ping");
          sent = true;
          const echo = rest.join("\n");
          if (echo !== "ping") return;
          duplex.destroy();
          resolve({ status: 101, core: JSON.parse(line!) as Said, echo });
        };
        duplex.on("data", (data: Buffer) => {
          text += data.toString();
          read();
        });
        read();
      });
      req.on("response", (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, core: JSON.parse(Buffer.concat(chunks).toString()) as Said }));
      });
      req.setTimeout(10_000, () => req.destroy(new Error(`the socket at ${path} said nothing`)));
      req.on("error", reject);
      req.end();
    });

  it.each(["/api/stream?token=a-token", "/api/product/stream?project=acme&token=a-token"])("opens the socket at %s, both ways", async (path) => {
    const got = await socket(path, "websocket");
    expect(got).toMatchObject({ status: 101, echo: "ping", core: { url: path } });
    expect(received(got.core!.headers)).toEqual({ host: "panel.example.com", upgrade: "websocket" });
  });

  it("carries no upgrade but a WebSocket's", async () => {
    const got = await socket("/api/v1/whoami", "h2c");
    expect(got.status).toBe(200);
    expect(received(got.core!.headers)).toEqual({ host: "panel.example.com" });
  });
});

describe("a core that does not answer", () => {
  const SECRET = "a-secret-key-in-a-query";
  // Any path of the core's may carry a key in its query, not only the streams, the sockets and the
  // sign-in: the core's gate reads `?token=` on every request that sends no header or cookie.
  const carrying = [
    `/api/stream?token=${SECRET}`,
    `/api/temporal/stream?token=${SECRET}`,
    `/auth/register?invite=${SECRET}`,
    `/api/v1/projects?token=${SECRET}`,
    `/api/product/acme/documents/file/spec.md?token=${SECRET}`,
  ];

  it("is said with the remedy, the page still opens, and a core recreated elsewhere is found again", async () => {
    const [core, network, panel] = [inject("core"), inject("network"), inject("panel")];
    const holder = `${core}-holder`;
    try {
      await ask(port, `/api/v1/whoami?token=${SECRET}`);
      docker("rm", "-f", core);
      const unanswered: [string, Record<string, string>?][] = [
        ["/api/v1/projects"],
        ...carrying.map((path): [string] => [path]),
        [`/__beeverforge_preview/enter?t=${SECRET}`, { host: "web--acme--12.preview.localhost" }],
      ];
      for (const [path, headers] of unanswered) {
        const answer = await ask(port, path, { headers });
        expect([502, 504], path).toContain(answer.status);
        expect((JSON.parse(answer.text) as { detail: string }).detail, path).toContain("docker compose");
        // The image's own answer, on either host: not to be framed either.
        expect(answer.headers["x-frame-options"], path).toBe("DENY");
        expect(answer.headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
      }
      expect((await ask(port, "/")).status).toBe(200);
      // Takes the address the core left, so the new core has another.
      docker("run", "-d", "--name", holder, "--network", network, "node:24-alpine", "sleep", "120");
      startCore(core, network);
      await until("the panel finding the core again", async () => (await ask(port, "/api/ready")).status === 200);
    } finally {
      dockerSays("rm", "-f", holder);
      if (dockerSays("inspect", core).status !== 0) startCore(core, network);
    }
    const logs = logsOf(panel);
    expect(logs).toContain("GET /api/v1/whoami");
    expect(logs, "a key in a query is in the log").not.toContain(SECRET);
    // nginx quotes the whole request line in an error line, so none is written; the access log says
    // what the core did not answer, by path and status. Lines that quote no request (the server
    // starting) are not what this is about.
    expect(logs, "a request's error is in the log").not.toMatch(/\[[a-z]+\][^\n]*request: "/);
    expect(logs).toMatch(/"GET \/api\/v1\/projects HTTP\/1\.1" 50[24] \d+ host="[^"]*" core="[^"]*" core_status="[^"]*"/);
  });
});
