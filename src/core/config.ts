// App state -> sing-box config. Pure; tested in config.test.ts.
import type { Proxy, Rule, Server, Settings } from "./store";

export const serverTag = (id: string) => `s:${id}`;
export const proxyTag = (id: string) => `p:${id}`;
const ruleSetTag = (url: string) => `rs:${url}`;
export const TUN_TAG = "tun";
// Kept off the TUN entirely so LAN devices (router, printers, NAS) keep working.
const LAN_CIDRS = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "fc00::/7", "fe80::/10"];

interface Input {
  servers: Server[];
  proxies: Proxy[];
  rules: Rule[];
  settings: Settings;
}

interface Opts {
  secret: string;
  clashPort: number;
  /** Remote rule-set URL -> downloaded local path (relative to sing-box's cwd). Missing = not downloaded. */
  ruleSetFiles: Record<string, string>;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** sing-box match fields for a rule, or null if it can't be emitted safely. */
function matchFields(rule: Rule, files: Record<string, string>) {
  const fields: Record<string, string[]> = {};
  for (const { kind, value } of rule.conditions) {
    // A missing list would silently broaden the rule (e.g. "ads from X" -> "all of X"), so drop the rule instead.
    if (kind === "rule_set" && !files[value]) return null;
    const [k, v] =
      kind === "rule_set"
        ? ["rule_set", ruleSetTag(value)]
        : kind === "process_path" && value.endsWith(".app")
          ? ["process_path_regex", `^${escapeRegex(value)}/`] // a picked .app bundle covers its helpers too
          : [kind, value];
    (fields[k] ??= []).push(v);
  }
  // No conditions would match everything.
  return Object.keys(fields).length ? fields : null;
}

export function buildConfig({ servers, proxies, rules, settings }: Input, opts: Opts) {
  const ids = new Set(servers.map((s) => s.id));
  // Proxies whose server vanished (e.g. dropped by a subscription refresh) are skipped, not fatal.
  const live = proxies.filter((p) => p.enabled && ids.has(p.serverId));

  const tun = settings.tunEnabled;
  const tunServer = tun && settings.tunServerId && ids.has(settings.tunServerId) ? settings.tunServerId : undefined;

  const routeRules: Record<string, unknown>[] = rules.flatMap((r) => {
    const inbound = live.filter((p) => p.ruleSetIds.includes(r.id)).map((p) => proxyTag(p.id));
    if (tun && settings.tunRuleIds.includes(r.id)) inbound.push(TUN_TAG);
    const fields = matchFields(r, opts.ruleSetFiles);
    const t = r.target;
    const action =
      t.type === "block"
        ? { action: "reject" }
        : t.type === "direct"
          ? { outbound: "direct" }
          : ids.has(t.serverId)
            ? { outbound: serverTag(t.serverId) }
            : null;
    return r.enabled && inbound.length && fields && action ? [{ inbound, ...fields, ...action }] : [];
  });
  const usedSets = [...new Set(routeRules.flatMap((r) => (r.rule_set as string[] | undefined) ?? []))];

  return {
    log: { level: settings.logLevel, timestamp: true },
    inbounds: [
      ...live.map((p) => ({ type: "mixed", tag: proxyTag(p.id), listen: "127.0.0.1", listen_port: p.port })),
      ...(tun
        ? [
            {
              type: "tun",
              tag: TUN_TAG,
              address: ["172.19.0.1/30", "fdfe:dcba:9876::1/126"],
              auto_route: true,
              strict_route: true,
              stack: "mixed",
              route_exclude_address: LAN_CIDRS,
            },
          ]
        : []),
    ],
    // ponytail: every server is an outbound so latency tests work; one invalid server fails `sing-box check`
    // for the whole config (old one keeps running). Validate per server on import if that bites.
    outbounds: [{ type: "direct", tag: "direct" }, ...servers.map((s) => ({ ...s.outbound, tag: serverTag(s.id) }))],
    route: {
      rules: [
        { action: "sniff" }, // recovers domains for apps that hand the proxy a bare IP
        ...(tun
          ? [
              { inbound: [TUN_TAG], protocol: "dns", action: "hijack-dns" },
              // Reject QUIC (HTTP/3) so browsers fall back to TCP at once: UDP is often blocked or flaky,
              // through proxies and on filtered networks alike (ERR_QUIC_PROTOCOL_ERROR).
              { inbound: [TUN_TAG], network: "udp", port: 443, action: "reject" },
            ]
          : []),
        ...routeRules,
        ...live.map((p) => ({ inbound: [proxyTag(p.id)], outbound: serverTag(p.serverId) })),
        ...(tun ? [{ inbound: [TUN_TAG], outbound: tunServer ? serverTag(tunServer) : "direct" }] : []),
      ],
      rule_set: usedSets.map((tag) => ({ type: "local", tag, format: "binary", path: opts.ruleSetFiles[tag.slice(3)] })),
      find_process: routeRules.some((r) => Object.keys(r).some((k) => k.startsWith("process_"))),
      final: "direct",
      // TUN only: bind outbound sockets to the physical interface so our own traffic doesn't loop into the TUN,
      // and resolve proxy server hostnames with the system resolver rather than through themselves.
      ...(tun && { auto_detect_interface: true, default_domain_resolver: "local" }),
    },
    // TUN only: hijacked DNS is answered by DoH through the TUN's server (avoids local DNS poisoning/leaks).
    ...(tun && {
      dns: {
        servers: [
          { type: "local", tag: "local" },
          ...(tunServer ? [{ type: "https", tag: "remote", server: "1.1.1.1", detour: serverTag(tunServer) }] : []),
        ],
        final: tunServer ? "remote" : "local",
        // Hand apps A records only: with an IPv6 TUN address they'd otherwise prefer IPv6, which fails on
        // IPv4-only networks/servers ("no route to host"). ponytail: make it a setting if someone has working IPv6.
        strategy: "ipv4_only",
      },
    }),
    experimental: { clash_api: { external_controller: `127.0.0.1:${opts.clashPort}`, secret: opts.secret } },
  };
}
