import { expect, it } from "vitest";
import { buildConfig, proxyTag, serverTag } from "./config";
import { parseLinks } from "./links";
import type { Proxy, Server } from "./store";
import { hasSingbox, singboxCheck } from "./test-singbox";

const [a, b] = parseLinks("trojan://p@a.com:443#A\nhy2://p@b.com:443#B").ok.map((l, i): Server => ({ ...l, id: `srv${i}` }));
const proxy = (id: string, port: number, serverId: string, enabled = true): Proxy => ({ id, name: id, port, serverId, enabled, ruleSetIds: [] });

const state = {
  servers: [a, b],
  proxies: [proxy("p1", 2080, "srv0"), proxy("p2", 2081, "srv1", false), proxy("p3", 2082, "gone")],
  settings: { logLevel: "warn" as const },
};
const cfg = buildConfig(state, { secret: "sek", clashPort: 9090 });

it("one mixed inbound per enabled proxy with a live server", () => {
  expect(cfg.inbounds).toEqual([{ type: "mixed", tag: proxyTag("p1"), listen: "127.0.0.1", listen_port: 2080 }]);
  expect(cfg.route.rules).toEqual([{ inbound: [proxyTag("p1")], outbound: serverTag("srv0") }]);
});

it("all servers become outbounds, plus direct", () => {
  expect(cfg.outbounds.map((o) => o.tag)).toEqual(["direct", serverTag("srv0"), serverTag("srv1")]);
  expect(cfg.outbounds[1]).toMatchObject({ type: "trojan", server: "a.com" });
});

it("clash api + log level", () => {
  expect(cfg.experimental.clash_api).toEqual({ external_controller: "127.0.0.1:9090", secret: "sek" });
  expect(cfg.log.level).toBe("warn");
});

it.skipIf(!hasSingbox)("passes sing-box check, including the empty state", () => {
  singboxCheck(cfg);
  singboxCheck(buildConfig({ servers: [], proxies: [], settings: { logLevel: "info" } }, { secret: "x", clashPort: 1 }));
});
