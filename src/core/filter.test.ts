import { expect, it } from "vitest";
import { DEFAULT_FILTER, filterServers } from "./filter";
import { parseLinks } from "./links";
import type { Server } from "./store";

const [a, b, c, d] = parseLinks("trojan://p@a.com:443#A\nhy2://p@b.com:443#B\ntrojan://p@c.com:443#C\ntrojan://p@d.com:443#D").ok;
const servers: Server[] = [
  { ...a, id: "a", latency: 300 },
  { ...b, id: "b", latency: -1, subscriptionId: "s1" },
  { ...c, id: "c", subscriptionId: "s1" },
  { ...d, id: "d", latency: 100, subscriptionId: "s1" },
];
const ids = (f: Partial<typeof DEFAULT_FILTER>) => filterServers(servers, { ...DEFAULT_FILTER, ...f }).map((s) => s.id);

it("filters by group, protocol, status and query", () => {
  expect(ids({ group: "manual" })).toEqual(["a"]);
  expect(ids({ group: "s1", protocol: "trojan" })).toEqual(["c", "d"]);
  expect(ids({ status: "ok" })).toEqual(["a", "d"]);
  expect(ids({ status: "timeout" })).toEqual(["b"]);
  expect(ids({ status: "untested" })).toEqual(["c"]);
  expect(ids({ query: "D.COM" })).toEqual(["d"]);
});

it("sorts by latency (fastest, untested, timed out) and name", () => {
  expect(ids({ sort: "latency" })).toEqual(["d", "a", "c", "b"]);
  expect(ids({ sort: "name" })).toEqual(["a", "b", "c", "d"]);
});
