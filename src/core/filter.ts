import type { Protocol } from "./links";
import type { Server } from "./store";

export interface ServerFilter {
  query: string;
  group: "all" | "manual" | string; // subscription id
  protocol: "all" | Protocol;
  status: "all" | "ok" | "untested" | "timeout";
  sort: "default" | "latency" | "name";
}

export const DEFAULT_FILTER: ServerFilter = { query: "", group: "all", protocol: "all", status: "all", sort: "default" };

const statusOf = (s: Server) => (s.latency === undefined ? "untested" : s.latency < 0 ? "timeout" : "ok");
// Fastest first, then untested, then timed out.
const latencyRank = (s: Server) => (s.latency === undefined ? 1e9 : s.latency < 0 ? 2e9 : s.latency);

export function filterServers(servers: Server[], f: ServerFilter) {
  const q = f.query.toLowerCase();
  const out = servers.filter(
    (s) =>
      (f.group === "all" || (f.group === "manual" ? !s.subscriptionId : s.subscriptionId === f.group)) &&
      (f.protocol === "all" || s.protocol === f.protocol) &&
      (f.status === "all" || statusOf(s) === f.status) &&
      `${s.name} ${s.protocol} ${s.outbound.server}`.toLowerCase().includes(q),
  );
  if (f.sort === "latency") out.sort((a, b) => latencyRank(a) - latencyRank(b));
  if (f.sort === "name") out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
