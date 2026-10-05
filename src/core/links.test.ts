import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { b64decode, parseLink, parseLinks } from "./links";

const UUID = "b831381d-6324-4d53-ad4f-8cda48b30811";
const PBK = "jNXHt1yRo0vDuchQlIP6Z0ZvjT3KtzVI-T4E7RoLJS0";

const vmessLink = (o: object) => "vmess://" + Buffer.from(JSON.stringify(o)).toString("base64");

describe("parseLink", () => {
  it("vless + reality + vision", () => {
    const r = parseLink(
      `vless://${UUID}@1.2.3.4:443?security=reality&sni=www.apple.com&fp=firefox&pbk=${PBK}&sid=6ba85179e30d4fc2&flow=xtls-rprx-vision&type=tcp#My%20Reality`,
    );
    expect(r).toEqual({
      name: "My Reality",
      protocol: "vless",
      outbound: {
        type: "vless",
        server: "1.2.3.4",
        server_port: 443,
        uuid: UUID,
        flow: "xtls-rprx-vision",
        tls: {
          enabled: true,
          server_name: "www.apple.com",
          utls: { enabled: true, fingerprint: "firefox" },
          reality: { enabled: true, public_key: PBK, short_id: "6ba85179e30d4fc2" },
        },
      },
    });
  });

  it("vless + ws + tls with early data", () => {
    const { outbound } = parseLink(
      `vless://${UUID}@example.com:443?security=tls&type=ws&host=cdn.example.com&path=%2Fws%3Fed%3D2048&alpn=h2,http/1.1`,
    );
    expect(outbound.tls).toEqual({ enabled: true, server_name: "example.com", alpn: ["h2", "http/1.1"] });
    expect(outbound.transport).toEqual({
      type: "ws",
      path: "/ws",
      headers: { Host: "cdn.example.com" },
      max_early_data: 2048,
      early_data_header_name: "Sec-WebSocket-Protocol",
    });
  });

  it("vless + grpc, no tls, ipv6, unnamed", () => {
    const r = parseLink(`vless://${UUID}@[2001:db8::1]:8443?type=grpc&serviceName=svc`);
    expect(r.name).toBe("2001:db8::1:8443");
    expect(r.outbound).toMatchObject({ server: "2001:db8::1", transport: { type: "grpc", service_name: "svc" } });
    expect(r.outbound.tls).toBeUndefined();
  });

  it("vmess ws tls", () => {
    const r = parseLink(
      vmessLink({ v: "2", ps: "🇩🇪 vm", add: "vm.example.com", port: "443", id: UUID, aid: "0", scy: "auto", net: "ws", host: "h.example.com", path: "/vm", tls: "tls", sni: "" }),
    );
    expect(r.name).toBe("🇩🇪 vm");
    expect(r.outbound).toEqual({
      type: "vmess",
      server: "vm.example.com",
      server_port: 443,
      uuid: UUID,
      security: "auto",
      alter_id: 0,
      tls: { enabled: true, server_name: "h.example.com" },
      transport: { type: "ws", path: "/vm", headers: { Host: "h.example.com" } },
    });
  });

  it("trojan defaults to tls, password with colon", () => {
    const r = parseLink("trojan://pa%3Ass@t.example.com:443?sni=s.example.com&allowInsecure=1#tr");
    expect(r.outbound).toEqual({
      type: "trojan",
      server: "t.example.com",
      server_port: 443,
      password: "pa:ss",
      tls: { enabled: true, server_name: "s.example.com", insecure: true },
    });
  });

  it("ss SIP002 base64 userinfo + plugin", () => {
    const r = parseLink(`ss://${btoa("aes-256-gcm:secret")}@s.example.com:8388/?plugin=obfs-local%3Bobfs%3Dhttp%3Bobfs-host%3Dx.com#ss1`);
    expect(r.outbound).toEqual({
      type: "shadowsocks",
      server: "s.example.com",
      server_port: 8388,
      method: "aes-256-gcm",
      password: "secret",
      plugin: "obfs-local",
      plugin_opts: "obfs=http;obfs-host=x.com",
    });
  });

  it("ss 2022 plain userinfo and legacy base64 form", () => {
    expect(parseLink("ss://2022-blake3-aes-128-gcm:a2V5a2V5a2V5a2V5a2V5aw%3D%3D@1.1.1.1:443").outbound).toMatchObject({
      method: "2022-blake3-aes-128-gcm",
      password: "a2V5a2V5a2V5a2V5a2V5aw==",
    });
    const legacy = parseLink(`ss://${btoa("chacha20-ietf-poly1305:pw@2.2.2.2:8000")}#old`);
    expect(legacy).toMatchObject({ name: "old", outbound: { server: "2.2.2.2", server_port: 8000, password: "pw" } });
  });

  it("hysteria2 with obfs, hy2 alias", () => {
    const r = parseLink("hy2://pass@h.example.com:8443?sni=x.com&insecure=1&obfs=salamander&obfs-password=ob#hy");
    expect(r.outbound).toEqual({
      type: "hysteria2",
      server: "h.example.com",
      server_port: 8443,
      password: "pass",
      obfs: { type: "salamander", password: "ob" },
      tls: { enabled: true, server_name: "x.com", insecure: true },
    });
  });

  it("rejects unknown scheme and transport", () => {
    expect(() => parseLink("http://x.com")).toThrow(/unsupported scheme/);
    expect(() => parseLink(`vless://${UUID}@a.com:1?type=xhttp`)).toThrow(/unsupported transport/);
  });
});

describe("parseLinks", () => {
  const a = `trojan://p@a.com:443#a`;
  const b = `hy2://p@b.com:443#b`;

  it("splits lines and collects errors", () => {
    const r = parseLinks(`${a}\n\n  ${b}\nfoo://bar`);
    expect(r.ok.map((x) => x.name)).toEqual(["a", "b"]);
    expect(r.ok[0].raw).toBe(a);
    expect(r.errors).toHaveLength(1);
  });

  it("decodes a base64 blob", () => {
    expect(parseLinks(btoa(`${a}\n${b}`)).ok).toHaveLength(2);
  });

  it("b64decode handles url-safe, no padding", () => {
    expect(b64decode("aGk_Pz8")).toBe("hi???");
  });
});

// Feeds every parsed outbound to the real sing-box binary, catching wrong field names/shapes.
const triple = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "linux-x64": "x86_64-unknown-linux-gnu",
  "linux-arm64": "aarch64-unknown-linux-gnu",
}[`${process.platform}-${process.arch}`];
const bin = `src-tauri/binaries/sing-box-${triple}`;

it.skipIf(!existsSync(bin))("sing-box check accepts all parsed outbounds", () => {
  const links = [
    `vless://${UUID}@1.2.3.4:443?security=reality&sni=www.apple.com&pbk=${PBK}&sid=6ba85179e30d4fc2&flow=xtls-rprx-vision`,
    `vless://${UUID}@e.com:443?security=tls&type=ws&host=h.com&path=%2Fws%3Fed%3D2048`,
    `vless://${UUID}@e.com:443?security=tls&type=grpc&serviceName=svc`,
    `vless://${UUID}@e.com:443?security=tls&type=httpupgrade&host=h.com&path=%2Fu`,
    vmessLink({ add: "e.com", port: 443, id: UUID, net: "h2", host: "h.com", path: "/", tls: "tls" }),
    "trojan://p@e.com:443?type=ws&path=%2Ft",
    `ss://${btoa("aes-256-gcm:pw")}@e.com:8388`,
    "hy2://p@e.com:443?obfs=salamander&obfs-password=x",
  ];
  const outbounds = links.map((l, i) => ({ ...parseLink(l).outbound, tag: `o${i}` }));
  const file = join(mkdtempSync(join(tmpdir(), "sy-")), "c.json");
  writeFileSync(file, JSON.stringify({ outbounds }));
  execFileSync(bin, ["check", "-c", file], { stdio: "pipe" });
});
