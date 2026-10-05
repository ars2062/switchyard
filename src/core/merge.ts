import type { ParsedLink } from "./links";
import type { Server } from "./store";

/**
 * Replaces a subscription's servers with freshly parsed ones, reusing ids so proxies keep pointing
 * at "the same" server: exact link match first, then same name (providers often rotate uuid/host
 * but keep names). Unmatched old servers are dropped; unmatched new ones get fresh ids.
 */
export function mergeServers(old: Server[], fresh: (ParsedLink & { raw: string })[], subscriptionId: string): Server[] {
  const pool = old.filter((s) => s.subscriptionId === subscriptionId);
  const used = new Set<string>();
  const take = (pred: (s: Server) => boolean) => {
    const hit = pool.find((s) => !used.has(s.id) && pred(s));
    if (hit) used.add(hit.id);
    return hit;
  };
  // Two passes so an exact-raw match is never stolen by an earlier same-name entry.
  const byRaw = fresh.map((l) => take((s) => s.raw === l.raw));
  return fresh.map((l, i) => {
    const prev = byRaw[i] ?? take((s) => s.name === l.name);
    return {
      ...l,
      id: prev?.id ?? crypto.randomUUID(),
      subscriptionId,
      latency: byRaw[i]?.latency, // only still valid if the link is unchanged
    };
  });
}

/** Parses the `subscription-userinfo` header: "upload=1; download=2; total=3; expire=1700000000" (bytes, unix secs). */
export function parseUserinfo(header: string | null) {
  if (!header) return undefined;
  const f = Object.fromEntries(header.split(";").map((kv) => kv.split("=").map((x) => x.trim())));
  const num = (k: string) => Number(f[k]) || 0;
  if (!("total" in f) && !("download" in f)) return undefined;
  return { used: num("upload") + num("download"), total: num("total"), expire: num("expire") || undefined };
}
