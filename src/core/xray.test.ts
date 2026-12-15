import { describe, expect, it } from "vitest";
import { parseLinks } from "./links";
import { hasSingbox, singboxCheck } from "./test-singbox";

const proxy = (streamSettings: object = {}) => ({
  tag: "proxy",
  protocol: "vless",
  settings: { vnext: [{ address: "example.com", port: 443, users: [{ id: "b831381d-6324-4d53-ad4f-8cda48b30811", encryption: "none" }] }] },
  streamSettings,
});
const config = (outbounds: object[]) => ({ remarks: "Example", outbounds, routing: { balancers: [{ tag: "auto" }] } });

const ws = proxy({
  network: "ws", security: "tls",
  tlsSettings: { serverName: "cdn.example.com", fingerprint: "chrome", alpn: ["http/1.1"] },
  wsSettings: { host: "cdn.example.com", path: "/ws?ed=2048", headers: { Authorization: "Bearer example" } },
});

describe("Xray subscriptions", () => {
  it("imports single and base64-encoded JSON configs with TLS and WebSocket headers", () => {
    for (const text of [JSON.stringify(config([ws])), btoa(JSON.stringify([config([ws])]))]) {
      const result = parseLinks(text);
      expect(result.errors).toEqual([]);
      expect(result.warning).toContain("provider routing");
      expect(result.ok).toHaveLength(1);
      expect(result.ok[0]).toMatchObject({ name: "Example", protocol: "vless", outbound: {
        server: "example.com", server_port: 443,
        tls: { enabled: true, server_name: "cdn.example.com", utls: { enabled: true, fingerprint: "chrome" } },
        transport: { type: "ws", path: "/ws", headers: { Host: "cdn.example.com", Authorization: "Bearer example" }, max_early_data: 2048 },
      } });
    }
  });

  it("imports Shadowsocks, Trojan, VMess and standard gRPC endpoints", () => {
    const result = parseLinks(JSON.stringify(config([
      { protocol: "shadowsocks", settings: { servers: [{ address: "example.com", port: 8388, method: "aes-256-gcm", password: "example" }] } },
      { protocol: "trojan", settings: { servers: [{ address: "example.com", port: 443, password: "example" }] }, streamSettings: { security: "tls" } },
      { ...proxy(), protocol: "vmess" },
      proxy({ network: "grpc", grpcSettings: { serviceName: "service" } }),
    ])));
    expect(result.errors).toEqual([]);
    expect(result.ok.map((p) => p.protocol)).toEqual(["shadowsocks", "trojan", "vmess", "vless"]);
  });

  it("maps Xray unsafe to native TLS and removes unavailable cipher choices", () => {
    const result = parseLinks(JSON.stringify(config([proxy({
      security: "tls",
      tlsSettings: { fingerprint: "unsafe", cipherSuites: "TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA256:TLS_AES_128_GCM_SHA256" },
    })])));
    expect(result.errors).toEqual([]);
    expect(result.ok[0].outbound.tls).toMatchObject({ enabled: true, cipher_suites: ["TLS_AES_128_GCM_SHA256"] });
    expect((result.ok[0].outbound.tls as { utls?: unknown }).utls).toBeUndefined();
    expect(result.warning).toContain("cipher choices are omitted");
    expect(parseLinks(JSON.stringify(config([proxy({ security: "tls", tlsSettings: { cipherSuites: "TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA256" } })]))).ok).toEqual([]);
  });

  it("rejects VLESS encryption and custom certificate settings", () => {
    const encrypted = { ...proxy(), settings: { vnext: [{ address: "example.com", port: 443, users: [{ id: "example", encryption: "mlkem768x25519plus.example" }] }] } };
    const result = parseLinks(JSON.stringify(config([encrypted, proxy({ security: "tls", tlsSettings: { pinnedPeerCertSha256: ["example"] } })])));
    expect(result.ok).toEqual([]);
    expect(result.errors).toEqual(["1 skipped: VLESS encryption is unsupported", "1 skipped: Xray custom certificate settings are unsupported"]);
  });

  it("deduplicates endpoints and ignores direct, block and DNS outbounds", () => {
    const result = parseLinks(JSON.stringify([config([ws, { protocol: "freedom" }, { protocol: "blackhole" }, { protocol: "dns" }]), config([ws])]));
    expect(result.ok).toHaveLength(1);
    expect(result.errors).toEqual([]);
    expect(parseLinks(JSON.stringify(config([ws]))).ok[0].raw).toBe(result.ok[0].raw);
  });

  it("reports unsupported settings without dropping supported endpoints", () => {
    const result = parseLinks(JSON.stringify(config([
      ws,
      proxy({ sockopt: { dialerProxy: "other" } }),
      proxy({ network: "grpc", grpcSettings: { multiMode: true } }),
      proxy({ network: "raw", rawSettings: { header: { type: "http" } } }),
      proxy({ network: "httpupgrade", httpupgradeSettings: { headers: { Authorization: "example" } } }),
      proxy({ network: "xhttp" }),
    ])));
    expect(result.ok).toHaveLength(1);
    expect(result.errors.join(" ")).toMatch(/proxy chains.*multiMode.*header disguise.*custom headers.*xhttp/);
  });

  it("rejects malformed JSON and invalid endpoints with concise errors", () => {
    expect(parseLinks("[{bad").errors).toEqual(["Invalid JSON subscription"]);
    expect(parseLinks('[{"outbounds":null}]').ok).toEqual([]);
    const bad = { ...proxy(), settings: { vnext: [{ address: "example.com", port: 0, users: [] }] } };
    expect(parseLinks(JSON.stringify(config([bad]))).errors).toEqual(["1 skipped: invalid Xray outbound settings"]);
  });

  it.skipIf(!hasSingbox)("produces valid sing-box outbounds", () => {
    const result = parseLinks(JSON.stringify(config([ws, proxy({ network: "grpc", grpcSettings: { serviceName: "service" } })])));
    singboxCheck({ outbounds: result.ok.map((p, i) => ({ ...p.outbound, tag: `test-${i}` })) });
  });
});
