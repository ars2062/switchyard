import { create } from "zustand";
import { clash, clashFetch, SECRET } from "./clash";

export interface Conn {
  id: string;
  host: string;
  port: string;
  network: string;
  process?: string;
  inbound: string; // proxy tag
  rule: string;
  outbound: string; // outbound tag
  upload: number;
  download: number;
  start: string;
}
export interface Speed {
  up: number;
  down: number;
}
interface RawConn {
  id: string;
  upload: number;
  download: number;
  start: string;
  chains: string[];
  rule: string;
  metadata: { host: string; destinationIP: string; destinationPort: string; network: string; processPath?: string; type: string };
}

type Totals = Map<string, Speed>;

/** Pure: turns a Clash /connections snapshot into rows + bytes/s per inbound, given the previous byte totals. */
export function digest(raw: RawConn[], prev: Totals | null, secs: number) {
  const next: Totals = new Map();
  const speed: Record<string, Speed> = {};
  const total: Speed = { up: 0, down: 0 };
  const conns = raw.map((c): Conn => {
    const inbound = c.metadata.type.split("/")[1] ?? "";
    next.set(c.id, { up: c.upload, down: c.download });
    // First snapshot after (re)connecting: no baseline, so report 0 instead of a spike of lifetime totals.
    if (prev) {
      const p = prev.get(c.id) ?? { up: 0, down: 0 };
      const up = (c.upload - p.up) / secs;
      const down = (c.download - p.down) / secs;
      const s = (speed[inbound] ??= { up: 0, down: 0 });
      s.up += up;
      s.down += down;
      total.up += up;
      total.down += down;
    }
    return {
      id: c.id,
      host: c.metadata.host || c.metadata.destinationIP,
      port: c.metadata.destinationPort,
      network: c.metadata.network,
      process: c.metadata.processPath?.replace(/ \([^)]*\)$/, "") || undefined, // strip sing-box's " (user)" suffix
      inbound,
      rule: c.rule,
      outbound: c.chains[0] ?? "",
      upload: c.upload,
      download: c.download,
      start: c.start,
    };
  });
  return { conns, speed, total, next };
}

export const useLive = create<{ conns: Conn[]; speed: Record<string, Speed>; total: Speed }>(() => ({
  conns: [],
  speed: {},
  total: { up: 0, down: 0 },
}));

let started = false;

/** Keeps a WebSocket to sing-box's /connections feed (pushed ~1/s); reconnects across restarts. */
export function startLive() {
  if (started) return;
  started = true;
  let prev: Totals | null = null;
  let last = 0;
  const connect = () => {
    const ws = new WebSocket(`ws://127.0.0.1:${clash.port}/connections?token=${encodeURIComponent(SECRET)}`);
    ws.onmessage = (e) => {
      const now = Date.now();
      const { conns, speed, total, next } = digest(JSON.parse(e.data).connections ?? [], prev, Math.max((now - last) / 1000, 0.1));
      prev = next;
      last = now;
      useLive.setState({ conns, speed, total });
    };
    ws.onclose = () => {
      prev = null;
      useLive.setState({ conns: [], speed: {}, total: { up: 0, down: 0 } });
      setTimeout(connect, 1500);
    };
  };
  connect();
}

export const closeConnection = (id: string) => clashFetch(`/connections/${id}`, { method: "DELETE" });
