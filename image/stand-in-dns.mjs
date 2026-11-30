// A stand-in for DNS, run in a container: it answers any name with the one IPv4 address in
// ADDRESS and writes in its log which kind of address was asked for.
import { createSocket } from "node:dgram";

const socket = createSocket("udp4");
socket.on("message", (query, from) => {
  // The question follows a 12-byte header: the name's labels, a zero, the type and the class.
  let end = 12;
  const labels = [];
  while (query[end]) {
    labels.push(query.toString("ascii", end + 1, end + 1 + query[end]));
    end += query[end] + 1;
  }
  const type = query.readUInt16BE(end + 1);
  console.log(`${{ 1: "A", 28: "AAAA" }[type] ?? type} ${labels.join(".")}`);
  const answers = type === 1 ? 1 : 0;
  const header = Buffer.from([query[0], query[1], 0x81, 0x80, 0, 1, 0, answers, 0, 0, 0, 0]);
  // A pointer to the question's name, type A, class IN, 5 s to live, 4 bytes of address.
  const record = Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 5, 0, 4, ...process.env.ADDRESS.split(".").map(Number)]);
  socket.send(Buffer.concat([header, query.subarray(12, end + 5), ...(answers ? [record] : [])]), from.port, from.address);
});
socket.bind(53);
