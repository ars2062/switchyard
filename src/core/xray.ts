import { z } from "zod";
import type { Outbound, ParsedLink } from "./links";

const object = z.record(z.string(), z.unknown());
const endpoint = z.object({ address: z.string().min(1), port: z.number().int().min(1).max(65535) });
const user = z.object({ id: z.string().min(1), encryption: z.string().optional(), flow: z.string().optional(), security: z.string().optional(), alterId: z.number().optional() });
const peer = endpoint.extend({ users: z.array(user).length(1) });
const passwordServer = endpoint.extend({ password: z.string().min(1), method: z.string().optional() });
const config = z.object({ remarks: z.string().optional(), outbounds: z.array(object) });

function convert(o: Record<string, unknown>): Pick<ParsedLink, "protocol" | "outbound"> {
  const settings = object.parse(o.settings);
  const stream = object.parse(o.streamSettings ?? {});
  const sockopt = object.parse(stream.sockopt ?? {});
  if (sockopt.dialerProxy || o.proxySettings) throw new Error("Xray proxy chains are unsupported");
  if (o.sendThrough) throw new Error("Xray sendThrough is unsupported");
  const outbound: Outbound = {};
  let protocol: ParsedLink["protocol"];
  if (o.protocol === "vless" || o.protocol === "vmess") {
    const [p] = z.array(peer).length(1).parse(settings.vnext);
    const u = p.users[0];
    protocol = o.protocol;
    if (protocol === "vless" && u.encryption && u.encryption !== "none") throw new Error("VLESS encryption is unsupported");
    Object.assign(outbound, { type: protocol, server: p.address, server_port: p.port, uuid: u.id });
    if (protocol === "vless") outbound.flow = u.flow || undefined;
    else Object.assign(outbound, { security: u.security || "auto", alter_id: u.alterId || 0 });
  } else if (o.protocol === "shadowsocks" || o.protocol === "trojan") {
    const [p] = z.array(passwordServer).length(1).parse(settings.servers);
    protocol = o.protocol;
    Object.assign(outbound, { type: protocol, server: p.address, server_port: p.port, password: p.password });
    if (protocol === "shadowsocks") outbound.method = z.string().min(1).parse(p.method);
  } else throw new Error(`unsupported Xray protocol: ${String(o.protocol)}`);

  const security = stream.security ?? "none";
  if (security === "tls" || security === "reality") {
    const t = object.parse(stream[security === "tls" ? "tlsSettings" : "realitySettings"] ?? {});
    const fingerprint = z.enum(["chrome", "firefox", "edge", "safari", "360", "qq", "ios", "android", "random", "randomized", "unsafe"]).optional().parse(t.fingerprint) ?? "chrome";
    if (security === "reality" && fingerprint === "unsafe") throw new Error("REALITY requires a TLS fingerprint");
    if (t.pinnedPeerCertSha256 || t.verifyPeerCertByName || t.certificates || t.disableSystemRoot) throw new Error("Xray custom certificate settings are unsupported");
    outbound.tls = {
      enabled: true,
      server_name: z.string().optional().parse(t.serverName) || outbound.server,
      insecure: z.boolean().optional().parse(t.allowInsecure),
      alpn: z.array(z.string()).optional().parse(t.alpn),
      min_version: z.string().optional().parse(t.minVersion),
      max_version: z.string().optional().parse(t.maxVersion),
      cipher_suites: t.cipherSuites ? z.string().parse(t.cipherSuites).split(":").filter((suite) => !/^TLS_ECDHE_(ECDSA|RSA)_WITH_AES_128_CBC_SHA256$/.test(suite)) : undefined,
      utls: fingerprint === "unsafe" ? undefined : { enabled: true, fingerprint },
      reality: security === "reality" ? {
        enabled: true,
        public_key: z.string().min(1).parse(t.publicKey),
        short_id: z.string().optional().parse(t.shortId) ?? "",
      } : undefined,
    };
  } else if (security !== "none") throw new Error(`unsupported Xray security: ${String(security)}`);

  if (outbound.tls && (outbound.tls as { cipher_suites?: string[] }).cipher_suites?.length === 0) throw new Error("no supported TLS cipher suites");

  const network = stream.network ?? "tcp";
  const t = object.parse(stream[`${String(network)}Settings`] ?? {});
  if (network === "tcp" || network === "raw") {
    if (t.header && object.parse(t.header).type !== "none") throw new Error("Xray TCP header disguise is unsupported");
  } else if (network === "ws") {
    const path = z.string().optional().parse(t.path) || "/";
    const [pathname, query = ""] = path.split("?");
    const early = Number(new URLSearchParams(query).get("ed")) || undefined;
    const headers = z.record(z.string(), z.string()).parse(t.headers ?? {});
    if (t.host) headers.Host = z.string().parse(t.host);
    outbound.transport = { type: "ws", path: early ? pathname : path, headers, max_early_data: early, early_data_header_name: early ? "Sec-WebSocket-Protocol" : undefined };
  } else if (network === "grpc") {
    if (t.multiMode) throw new Error("Xray gRPC multiMode is unsupported");
    if (t.authority || t.user_agent) throw new Error("Xray custom gRPC authority/user-agent is unsupported");
    outbound.transport = { type: "grpc", service_name: z.string().optional().parse(t.serviceName) ?? "" };
  } else if (network === "httpupgrade") {
    if (t.headers && Object.keys(object.parse(t.headers)).length) throw new Error("Xray HTTPUpgrade custom headers are unsupported");
    outbound.transport = { type: "httpupgrade", host: z.string().optional().parse(t.host), path: z.string().optional().parse(t.path) || "/" };
  } else throw new Error(`unsupported Xray transport: ${String(network)}`);
  return { protocol, outbound };
}

/** Imports individual proxy endpoints from Xray configs; routing and balancers remain app-managed. */
export function parseXray(value: unknown) {
  const ok: (ParsedLink & { raw: string })[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  const reasons = new Map<string, number>();
  for (const [index, item] of (Array.isArray(value) ? value : [value]).entries()) {
    const result = config.safeParse(item);
    if (!result.success) {
      errors.push(`Xray config ${index + 1}: invalid configuration`);
      continue;
    }
    const c = result.data;
    for (const o of c.outbounds) {
      if (o.protocol === "freedom" || o.protocol === "blackhole" || o.protocol === "dns") continue;
      try {
        const parsed = convert(o);
        const raw = JSON.stringify(parsed.outbound);
        if (seen.has(raw)) continue;
        seen.add(raw);
        const tag = typeof o.tag === "string" ? o.tag : String(index + 1);
        const name = c.remarks ? `${c.remarks}${c.outbounds.length > 1 ? ` · ${tag}` : ""}` : tag;
        ok.push({ ...parsed, name, raw });
      } catch (e) {
        const reason = e instanceof z.ZodError ? "invalid Xray outbound settings" : (e as Error).message;
        reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      }
    }
  }
  for (const [reason, count] of reasons) errors.push(`${count} skipped: ${reason}`);
  return { ok, errors, warning: "Xray JSON: imported individual endpoints; provider routing, balancers, DNS and multiplexing are not applied. Unsupported TLS CBC-SHA256 cipher choices are omitted." };
}
