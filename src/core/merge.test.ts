import { expect, it } from "vitest";
import { parseLinks } from "./links";
import { mergeServers, parseUserinfo } from "./merge";
import type { Server } from "./store";

const parse = (...links: string[]) => parseLinks(links.join("\n")).ok;

it("keeps ids by raw link, then by name; drops removed; leaves other subscriptions alone", () => {
  const old: Server[] = [
    { ...parse("trojan://p@a.com:443#A")[0], id: "a", subscriptionId: "s1", latency: 50 },
    { ...parse("trojan://p@b.com:443#B")[0], id: "b", subscriptionId: "s1", latency: 60 },
    { ...parse("trojan://p@c.com:443#C")[0], id: "c", subscriptionId: "s1" },
    { ...parse("trojan://p@a.com:443#A")[0], id: "other", subscriptionId: "s2" },
  ];
  const merged = mergeServers(old, parse("trojan://p@new-b.com:443#B", "trojan://p@a.com:443#A", "trojan://p@d.com:443#D"), "s1");

  expect(merged.map((s) => s.id).slice(0, 2)).toEqual(["b", "a"]);
  expect(merged[0]).toMatchObject({ outbound: { server: "new-b.com" }, latency: undefined }); // link changed → latency stale
  expect(merged[1].latency).toBe(50);
  expect(merged[2].id).not.toMatch(/^(a|b|c|other)$/);
  expect(merged.every((s) => s.subscriptionId === "s1")).toBe(true);
});

it("exact raw match wins over an earlier same-name entry", () => {
  const old: Server[] = [{ ...parse("trojan://p@x.com:443#Same")[0], id: "x", subscriptionId: "s" }];
  const merged = mergeServers(old, parse("trojan://p@y.com:443#Same", "trojan://p@x.com:443#Same"), "s");
  expect(merged[1].id).toBe("x");
  expect(merged[0].id).not.toBe("x");
});

it("parses subscription-userinfo", () => {
  expect(parseUserinfo("upload=1000; download=9000;total=900000;expire=1700000000")).toEqual({ used: 10000, total: 900000, expire: 1700000000 });
  expect(parseUserinfo("upload=0; download=5; total=0; expire=0")).toEqual({ used: 5, total: 0, expire: undefined });
  expect(parseUserinfo(null)).toBeUndefined();
  expect(parseUserinfo("garbage")).toBeUndefined();
});
