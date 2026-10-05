// App state -> sing-box config. Pure; tested in config.test.ts.
import type { Proxy, Server, Settings } from "./store";

export const serverTag = (id: string) => `s:${id}`;
export const proxyTag = (id: string) => `p:${id}`;

interface Input {
  servers: Server[];
  proxies: Proxy[];
  settings: Settings;
}

export function buildConfig({ servers, proxies, settings }: Input, opts: { secret: string; clashPort: number }) {
  const ids = new Set(servers.map((s) => s.id));
  // Proxies whose server vanished (e.g. dropped by a subscription refresh) are skipped, not fatal.
  const live = proxies.filter((p) => p.enabled && ids.has(p.serverId));
  return {
    log: { level: settings.logLevel, timestamp: true },
    inbounds: live.map((p) => ({ type: "mixed", tag: proxyTag(p.id), listen: "127.0.0.1", listen_port: p.port })),
    // ponytail: every server is an outbound so latency tests work; one invalid server fails `sing-box check`
    // for the whole config (old one keeps running). Validate per server on import if that bites.
    outbounds: [{ type: "direct", tag: "direct" }, ...servers.map((s) => ({ ...s.outbound, tag: serverTag(s.id) }))],
    route: {
      rules: live.map((p) => ({ inbound: [proxyTag(p.id)], outbound: serverTag(p.serverId) })),
      final: "direct",
    },
    experimental: { clash_api: { external_controller: `127.0.0.1:${opts.clashPort}`, secret: opts.secret } },
  };
}
