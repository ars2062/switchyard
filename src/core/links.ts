import { parseXray } from "./xray";

// Share links -> sing-box outbounds. Pure; no Tauri imports so Vitest can run it.

export const PROTOCOLS = ["vless", "vmess", "trojan", "shadowsocks", "hysteria2"] as const;
export type Protocol = (typeof PROTOCOLS)[number];
export type Outbound = Record<string, unknown>;
export interface ParsedLink {
  name: string;
  protocol: Protocol;
  outbound: Outbound;
}

// Accepts standard or url-safe base64, with or without padding; decodes as UTF-8.
export function b64decode(s: string): string {
  const t = s.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t.padEnd(Math.ceil(t.length / 4) * 4, "="));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function parseLink(raw: string): ParsedLink {
  const scheme = raw.slice(0, raw.indexOf("://")).toLowerCase();
  switch (scheme) {
    case "vless":
      return vless(raw);
    case "vmess":
      return vmess(raw);
    case "trojan":
      return trojan(raw);
    case "ss":
      return ss(raw);
    case "hysteria2":
    case "hy2":
      return hysteria2(raw);
    default:
      throw new Error(`unsupported scheme "${scheme}"`);
  }
}

/** Splits pasted text (or a base64 blob of links) into parsed links + per-line errors. */
export function parseLinks(text: string) {
  let t = text.trim();
  if (t && !t.startsWith("[") && !t.startsWith("{") && !t.includes("://")) {
    try {
      t = b64decode(t).trim();
    } catch {
      /* not base64; fall through and report per-line errors */
    }
  }
  if (t.startsWith("[") || t.startsWith("{")) {
    try {
      return parseXray(JSON.parse(t));
    } catch {
      return { ok: [], errors: ["Invalid JSON subscription"], warning: undefined };
    }
  }
  const ok: (ParsedLink & { raw: string })[] = [];
  const errors: string[] = [];
  for (const raw of t.split(/\s+/).filter(Boolean)) {
    try {
      ok.push({ ...parseLink(raw), raw });
    } catch (e) {
      errors.push(`${raw.length > 48 ? raw.slice(0, 48) + "…" : raw}: ${(e as Error).message}`);
    }
  }
  return { ok, errors, warning: undefined };
}

function parseUrl(raw: string) {
  // ponytail: hysteria2 multi-port ("host:443,20000-30000") fails URL parsing; add server_ports support if needed.
  const u = new URL(raw);
  const server = u.hostname.replace(/^\[|\]$/g, "");
  const server_port = Number(u.port);
  if (!server || !server_port) throw new Error("missing host or port");
  const user = decode(u.username) + (u.password ? ":" + decode(u.password) : "");
  return { p: u.searchParams, server, server_port, user, name: decode(u.hash.slice(1)) || `${server}:${server_port}` };
}

function tls(p: URLSearchParams, server: string, defaultOn = false) {
  const sec = p.get("security") || (defaultOn ? "tls" : "none");
  if (sec === "none") return undefined;
  const fp = p.get("fp") || (sec === "reality" ? "chrome" : ""); // reality requires uTLS
  const alpn = p.get("alpn");
  const insecure = p.get("allowInsecure") ?? p.get("insecure");
  return {
    enabled: true,
    server_name: p.get("sni") || p.get("peer") || server,
    insecure: insecure === "1" || insecure === "true" || undefined,
    alpn: alpn ? alpn.split(",") : undefined,
    utls: fp ? { enabled: true, fingerprint: fp } : undefined,
    reality: sec === "reality" ? { enabled: true, public_key: p.get("pbk") ?? "", short_id: p.get("sid") ?? "" } : undefined,
  };
}

function transport(type: string | null, host: string | null, path: string | null, serviceName: string | null) {
  switch (type || "tcp") {
    case "tcp":
    case "raw":
      return undefined;
    case "ws": {
      // "/path?ed=2048" is xray's early-data hint; sing-box wants it as separate fields.
      const [pathname, query = ""] = (path || "/").split("?");
      const ed = Number(new URLSearchParams(query).get("ed")) || undefined;
      return {
        type: "ws",
        path: ed ? pathname : path || "/",
        headers: host ? { Host: host } : undefined,
        max_early_data: ed,
        early_data_header_name: ed ? "Sec-WebSocket-Protocol" : undefined,
      };
    }
    case "grpc":
      return { type: "grpc", service_name: serviceName || path || "" };
    case "http":
    case "h2":
      return { type: "http", host: host ? host.split(",") : undefined, path: path || undefined };
    case "httpupgrade":
      return { type: "httpupgrade", host: host || undefined, path: path || "/" };
    default:
      throw new Error(`unsupported transport "${type}"`);
  }
}

const transportOf = (p: URLSearchParams) => transport(p.get("type"), p.get("host"), p.get("path"), p.get("serviceName"));

function vless(raw: string): ParsedLink {
  const { p, server, server_port, user, name } = parseUrl(raw);
  return {
    name,
    protocol: "vless",
    outbound: {
      type: "vless",
      server,
      server_port,
      uuid: user,
      flow: p.get("flow") || undefined,
      tls: tls(p, server),
      transport: transportOf(p),
    },
  };
}

function trojan(raw: string): ParsedLink {
  const { p, server, server_port, user, name } = parseUrl(raw);
  return {
    name,
    protocol: "trojan",
    outbound: { type: "trojan", server, server_port, password: user, tls: tls(p, server, true), transport: transportOf(p) },
  };
}

function vmess(raw: string): ParsedLink {
  // vmess://base64(json) — the v2rayN format.
  const j = JSON.parse(b64decode(raw.slice("vmess://".length)));
  const server = String(j.add ?? "");
  const server_port = Number(j.port);
  if (!server || !server_port) throw new Error("missing host or port");
  const p = new URLSearchParams({ security: j.tls || "none", sni: j.sni || j.host || "", fp: j.fp || "", alpn: j.alpn || "" });
  return {
    name: j.ps || `${server}:${server_port}`,
    protocol: "vmess",
    outbound: {
      type: "vmess",
      server,
      server_port,
      uuid: j.id,
      security: j.scy || "auto",
      alter_id: Number(j.aid) || 0,
      tls: tls(p, server),
      transport: transport(j.net, j.host || null, j.path || null, j.path || null),
    },
  };
}

function ss(raw: string): ParsedLink {
  let link = raw;
  // Legacy form: ss://base64(method:password@host:port)#name
  const hash = link.indexOf("#");
  const body = link.slice(5, hash < 0 ? undefined : hash).split("?")[0];
  if (!body.includes("@")) link = "ss://" + b64decode(body) + (hash < 0 ? "" : link.slice(hash));

  const { p, server, server_port, user, name } = parseUrl(link);
  // SIP002 userinfo is base64(method:password), or plain "method:password" for 2022 ciphers.
  const cred = user.includes(":") ? user : b64decode(user);
  const i = cred.indexOf(":");
  if (i < 0) throw new Error("missing method or password");
  const [plugin, ...opts] = (p.get("plugin") ?? "").split(";");
  return {
    name,
    protocol: "shadowsocks",
    outbound: {
      type: "shadowsocks",
      server,
      server_port,
      method: cred.slice(0, i),
      password: cred.slice(i + 1),
      plugin: plugin || undefined,
      plugin_opts: plugin ? opts.join(";") : undefined,
    },
  };
}

function hysteria2(raw: string): ParsedLink {
  const { p, server, server_port, user, name } = parseUrl(raw);
  const obfs = p.get("obfs");
  return {
    name,
    protocol: "hysteria2",
    outbound: {
      type: "hysteria2",
      server,
      server_port,
      password: user,
      obfs: obfs ? { type: obfs, password: p.get("obfs-password") ?? "" } : undefined,
      tls: tls(p, server, true),
    },
  };
}
