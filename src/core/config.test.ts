import { describe, expect, it } from "vitest";
import { buildConfig, proxyTag, serverTag, TUN_TAG } from "./config";
import { parseLinks } from "./links";
import type { Proxy, Rule, Server } from "./store";
import { compileRuleSet, hasSingbox, singboxCheck } from "./test-singbox";

const [a, b] = parseLinks("trojan://p@a.com:443#A\nhy2://p@b.com:443#B").ok.map((l, i): Server => ({ ...l, id: `srv${i}` }));
const proxy = (id: string, port: number, serverId: string, enabled = true, ruleSetIds: string[] = []): Proxy => ({
  id,
  name: id,
  port,
  serverId,
  enabled,
  ruleSetIds,
});
const rule = (id: string, conditions: Rule["conditions"], target: Rule["target"], enabled = true): Rule => ({ id, name: id, enabled, conditions, target });

const ADS = "https://example.com/ads.srs";
const rules: Rule[] = [
  rule("private", [{ kind: "ip_cidr", value: "10.0.0.0/8" }, { kind: "domain_suffix", value: "lan" }], { type: "direct" }),
  rule("ads", [{ kind: "rule_set", value: ADS }], { type: "block" }),
  rule("app", [{ kind: "process_path", value: "/Applications/Safari.app" }, { kind: "process_name", value: "curl" }], { type: "server", serverId: "srv1" }),
  rule("off", [{ kind: "domain", value: "x.com" }], { type: "block" }, false),
  rule("gone", [{ kind: "domain", value: "y.com" }], { type: "server", serverId: "nope" }),
  rule("empty", [], { type: "block" }),
  rule("missing-set", [{ kind: "rule_set", value: "https://example.com/missing.srs" }, { kind: "domain", value: "z.com" }], { type: "block" }),
];
const all = rules.map((r) => r.id);
const state = {
  servers: [a, b],
  proxies: [proxy("p1", 2080, "srv0", true, all), proxy("p2", 2081, "srv1", false, all), proxy("p3", 2082, "gone"), proxy("p4", 2083, "srv1", true, ["ads"])],
  rules,
  settings: { logLevel: "warn" as const, tunEnabled: false, tunRuleIds: [] as string[] },
};
const opts = { secret: "sek", clashPort: 9090, ruleSetFiles: { [ADS]: "rulesets/ads.srs" } };
const cfg = buildConfig(state, opts);

it("one mixed inbound per enabled proxy with a live server", () => {
  expect(cfg.inbounds.map((i) => [i.tag, i.listen_port])).toEqual([
    [proxyTag("p1"), 2080],
    [proxyTag("p4"), 2083],
  ]);
});

it("emits rules in order, scoped to attached proxies, then per-proxy fallbacks", () => {
  expect(cfg.route.rules).toEqual([
    { action: "sniff" },
    { inbound: [proxyTag("p1")], ip_cidr: ["10.0.0.0/8"], domain_suffix: ["lan"], outbound: "direct" },
    { inbound: [proxyTag("p1"), proxyTag("p4")], rule_set: [`rs:${ADS}`], action: "reject" },
    {
      inbound: [proxyTag("p1")],
      process_path_regex: ["^/Applications/Safari\\.app/"],
      process_name: ["curl"],
      outbound: serverTag("srv1"),
    },
    { inbound: [proxyTag("p1")], outbound: serverTag("srv0") },
    { inbound: [proxyTag("p4")], outbound: serverTag("srv1") },
  ]);
});

it("declares only used, downloaded rule sets and enables process lookup when needed", () => {
  expect(cfg.route.rule_set).toEqual([{ type: "local", tag: `rs:${ADS}`, format: "binary", path: "rulesets/ads.srs" }]);
  expect(cfg.route.find_process).toBe(true);
  expect(buildConfig({ ...state, rules: rules.slice(0, 2) }, opts).route.find_process).toBe(false);
});

it("all servers become outbounds, plus direct; clash api", () => {
  expect(cfg.outbounds.map((o) => o.tag)).toEqual(["direct", serverTag("srv0"), serverTag("srv1")]);
  expect(cfg.experimental.clash_api).toEqual({ external_controller: "127.0.0.1:9090", secret: "sek" });
});

it.skipIf(!hasSingbox)("passes sing-box check, including the empty state", () => {
  singboxCheck(buildConfig(state, { ...opts, ruleSetFiles: { [ADS]: compileRuleSet() } }));
  singboxCheck(buildConfig({ servers: [], proxies: [], rules: [], settings: { logLevel: "info", tunEnabled: false, tunRuleIds: [] } }, { ...opts, ruleSetFiles: {} }));
});

describe("TUN", () => {
  const tunState = { ...state, settings: { ...state.settings, tunEnabled: true, tunServerId: "srv1", tunRuleIds: ["private", "ads"] } };
  const tcfg = buildConfig(tunState, opts);

  it("adds the tun inbound, DNS hijack, attached rules and the TUN fallback", () => {
    expect(tcfg.inbounds.at(-1)).toMatchObject({ type: "tun", tag: TUN_TAG, auto_route: true, strict_route: true });
    expect(tcfg.route.rules[1]).toEqual({ inbound: [TUN_TAG], protocol: "dns", action: "hijack-dns" });
    expect(tcfg.route.rules[2]).toEqual({ inbound: [TUN_TAG], network: "udp", port: 443, action: "reject" });
    expect(tcfg.route.rules[3]).toMatchObject({ inbound: [proxyTag("p1"), TUN_TAG], ip_cidr: ["10.0.0.0/8"] });
    expect(tcfg.route.rules[5]).toMatchObject({ inbound: [proxyTag("p1")], process_name: ["curl"] }); // not attached to TUN
    expect(tcfg.route.rules.at(-1)).toEqual({ inbound: [TUN_TAG], outbound: serverTag("srv1") });
    expect(tcfg.route).toMatchObject({ auto_detect_interface: true, default_domain_resolver: "local" });
  });

  it("remote DoH through the TUN server; local DNS and direct fallback without one", () => {
    expect(tcfg.dns).toEqual({
      servers: [
        { type: "local", tag: "local" },
        { type: "https", tag: "remote", server: "1.1.1.1", detour: serverTag("srv1") },
      ],
      final: "remote",
      strategy: "ipv4_only",
    });
    const direct = buildConfig({ ...tunState, settings: { ...tunState.settings, tunServerId: "gone" } }, opts);
    expect(direct.dns).toEqual({ servers: [{ type: "local", tag: "local" }], final: "local", strategy: "ipv4_only" });
    expect(direct.route.rules.at(-1)).toEqual({ inbound: [TUN_TAG], outbound: "direct" });
  });

  it("no TUN bits when disabled", () => {
    expect(cfg.inbounds.some((i) => i.type === "tun")).toBe(false);
    expect("dns" in cfg).toBe(false);
  });

  it.skipIf(!hasSingbox)("passes sing-box check", () => {
    singboxCheck(buildConfig(tunState, { ...opts, ruleSetFiles: { [ADS]: compileRuleSet() } }));
  });
});
