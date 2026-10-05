import { expect, it } from "vitest";
import { digest } from "./live";

const conn = (id: string, inbound: string, upload: number, download: number) => ({
  id,
  upload,
  download,
  start: "",
  chains: ["s:x"],
  rule: "",
  metadata: { host: "a.com", destinationIP: "", destinationPort: "443", network: "tcp", processPath: "/usr/bin/curl (me)", type: `mixed/${inbound}` },
});

it("no speed on first snapshot, then per-inbound deltas per second; new conns count fully", () => {
  const first = digest([conn("1", "p:a", 100, 1000)], null, 1);
  expect(first.total).toEqual({ up: 0, down: 0 });
  expect(first.conns[0]).toMatchObject({ process: "/usr/bin/curl", inbound: "p:a", outbound: "s:x", host: "a.com" });

  const second = digest([conn("1", "p:a", 300, 5000), conn("2", "p:b", 50, 50)], first.next, 2);
  expect(second.speed).toEqual({ "p:a": { up: 100, down: 2000 }, "p:b": { up: 25, down: 25 } });
  expect(second.total).toEqual({ up: 125, down: 2025 });
});
