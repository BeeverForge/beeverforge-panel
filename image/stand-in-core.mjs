// A stand-in for the core, run in a container beside the panel's image: it answers with what
// reached it, so a test can see exactly what the image passed on, and with the few answers of the
// core's that an image in front of it could get wrong.
import { createHash } from "node:crypto";
import http from "node:http";

// Room for the large cookie a test sends, which Node would otherwise refuse before the test could
// see whether the image passed it on.
const server = http.createServer({ maxHeaderSize: 64 * 1024 }, (req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    const answer = (status, headers, text) => {
      res.writeHead(status, { "x-stand-in": "core", ...headers });
      res.end(text);
    };
    if (req.url.startsWith("/api/temporal/stream")) {
      // Held open, as the core holds it: the headers, then frames that arrive on their own. A frame
      // sent with the headers would pass even a hop that holds the rest back.
      res.writeHead(200, { "content-type": "text/event-stream", "x-stand-in": "core" });
      res.flushHeaders();
      setTimeout(() => res.write("data: first\n\n"), 200);
      setTimeout(() => res.write("data: second\n\n"), 400);
    } else if (req.url.startsWith("/auth/big-cookie")) {
      answer(303, { location: "/", "set-cookie": `__Host-beeverforge_token=${"t".repeat(12000)}; Path=/; Secure` }, "");
    } else if (req.url.startsWith("/auth/elsewhere")) {
      // The core's own address, the one the image passes to: the Location a rewrite would touch.
      answer(302, { location: "http://core:8787/next?a=1" }, "");
    } else if (req.url.startsWith("/api/accel")) {
      answer(200, { "x-accel-redirect": "/index.html", "content-type": "text/plain" }, "the core's own");
    } else if (req.url.startsWith("/api/bad-gateway")) {
      answer(502, { "content-type": "text/plain" }, "the core's own 502");
    } else if (req.url.startsWith("/framed")) {
      answer(200, { "x-frame-options": "SAMEORIGIN", "content-security-policy": "frame-ancestors 'self'" }, "framed");
    } else {
      const said = { method: req.method, url: req.url, headers: req.rawHeaders, bytes: body.length, sha256: createHash("sha256").update(body).digest("hex") };
      answer(200, { "content-type": "application/json" }, JSON.stringify(said));
    }
  });
});

server.on("upgrade", (req, socket) => {
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
  socket.write(`${JSON.stringify({ url: req.url, headers: req.rawHeaders })}\n`);
  socket.on("data", (data) => socket.write(data));
  socket.on("error", () => socket.destroy());
});

server.listen(8787, "0.0.0.0");
