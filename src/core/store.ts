import { create } from "zustand";
import { z } from "zod";
import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readTextFile, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { fetch } from "@tauri-apps/plugin-http";
import { invoke } from "@tauri-apps/api/core";
import { delay } from "./clash";
import { serverTag } from "./config";
import { parseLinks, PROTOCOLS } from "./links";
import { mergeServers, parseUserinfo } from "./merge";

const ServerSchema = z.object({
  id: z.string(),
  name: z.string(),
  protocol: z.enum(PROTOCOLS),
  raw: z.string(),
  outbound: z.record(z.string(), z.unknown()),
  subscriptionId: z.string().optional(),
  latency: z.number().optional(),
});
// Server membership lives on server.subscriptionId only (no serverIds list to keep in sync).
const SubscriptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  lastUpdated: z.number().optional(),
  lastError: z.string().optional(),
  // From the provider's subscription-userinfo header. Bytes; total 0 = unlimited; expire = unix seconds.
  usage: z.object({ used: z.number(), total: z.number(), expire: z.number().optional() }).optional(),
  autoRefreshHours: z.number().default(0), // 0 = manual only
});
const ProxySchema = z.object({
  id: z.string(),
  name: z.string(),
  port: z.number().int(),
  serverId: z.string(),
  enabled: z.boolean(),
  ruleSetIds: z.array(z.string()).default([]),
});
export const CONDITION_KINDS = [
  "domain",
  "domain_suffix",
  "domain_keyword",
  "ip_cidr",
  "rule_set",
  "process_name",
  "process_path",
] as const;
const RuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  // One entry per chip. rule_set values are remote .srs URLs; process_path may be a macOS .app bundle path.
  conditions: z.array(z.object({ kind: z.enum(CONDITION_KINDS), value: z.string() })),
  target: z.discriminatedUnion("type", [
    z.object({ type: z.literal("server"), serverId: z.string() }),
    z.object({ type: z.literal("direct") }),
    z.object({ type: z.literal("block") }),
  ]),
});
const SettingsSchema = z.object({
  logLevel: z.enum(["trace", "debug", "info", "warn", "error"]).default("warn"),
  autostart: z.boolean().default(false), // mirrors the OS login item (set via the autostart plugin)
  tunEnabled: z.boolean().default(false),
  tunServerId: z.string().optional(), // TUN traffic no rule matched goes here; "direct" (or unknown id) = direct; unset = not chosen yet
  tunRuleIds: z.array(z.string()).default([]),
});
// Persisted shape; later phases add rules and more settings.
const DataSchema = z.object({
  servers: z.array(ServerSchema).default([]),
  subscriptions: z.array(SubscriptionSchema).default([]),
  proxies: z.array(ProxySchema).default([]),
  rules: z.array(RuleSchema).default([]), // order matters: first match wins
  settings: SettingsSchema.prefault({}),
});

export type Server = z.infer<typeof ServerSchema>;
export type Subscription = z.infer<typeof SubscriptionSchema>;
export type Proxy = z.infer<typeof ProxySchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type Rule = z.infer<typeof RuleSchema>;
export type Condition = Rule["conditions"][number];
type Data = z.infer<typeof DataSchema>;

interface Store extends Data {
  loaded: boolean;
  error?: string;
  /** sing-box state, in memory. `error` may be set while running (rejected config, old one kept). */
  core: { running: boolean; version?: string; error?: string; tun?: boolean; tunStarting?: boolean };
  /** Rule-set downloads that failed on the last apply; affected rules are skipped. */
  ruleSetErrors: string[];
  /** Server ids with a latency test in flight. */
  testing: string[];
  /** Subscription ids currently being fetched. */
  refreshing: string[];
  load(): Promise<void>;
  addSubscription(url: string, name: string, autoRefreshHours: number): Promise<void>;
  refreshSubscription(id: string): Promise<void>;
  updateSubscription(id: string, patch: Partial<Pick<Subscription, "name" | "url" | "autoRefreshHours">>): void;
  removeSubscription(id: string): void;
  importLinks(text: string): { added: number; skipped: number; errors: string[] };
  removeServer(id: string): void;
  testLatency(ids: string[]): Promise<void>;
  createProxy(serverId: string): Promise<void>;
  updateProxy(id: string, patch: Partial<Pick<Proxy, "name" | "serverId" | "enabled" | "port" | "ruleSetIds">>): void;
  removeProxy(id: string): void;
  /** New rules apply to every existing proxy. */
  addRule(rule: Omit<Rule, "id">): void;
  updateRule(id: string, patch: Partial<Omit<Rule, "id">>): void;
  removeRule(id: string): void;
  moveRule(from: number, to: number): void;
  toggleRuleProxy(ruleId: string, proxyId: string): void;
  toggleRuleTun(ruleId: string): void;
  updateSettings(patch: Partial<Settings>): void;
  /** Turns TUN on/off. On first use picks a server so TUN isn't silently a pass-through. */
  setTun(on: boolean): void;
}

const dataFile = async () => join(await appDataDir(), "state.json");
let loading: Promise<void> | null = null;

export const useStore = create<Store>()((set, get) => ({
  servers: [],
  subscriptions: [],
  proxies: [],
  rules: [],
  settings: SettingsSchema.parse({}),
  core: { running: false },
  testing: [],
  ruleSetErrors: [],
  refreshing: [],
  loaded: false,

  load() {
    return (loading ??= loadData()); // StrictMode runs effects twice in dev; share one load
  },

  async addSubscription(url, name, autoRefreshHours) {
    const id = crypto.randomUUID();
    set((s) => ({ subscriptions: [...s.subscriptions, { id, url, name: name || new URL(url).hostname, autoRefreshHours }] }));
    await get().refreshSubscription(id);
  },

  async refreshSubscription(id) {
    const sub = get().subscriptions.find((s) => s.id === id);
    if (!sub || get().refreshing.includes(id)) return;
    lastTry.set(id, Date.now());
    set((s) => ({ refreshing: [...s.refreshing, id] }));
    const patch = (p: Partial<Subscription>) =>
      set((s) => ({ subscriptions: s.subscriptions.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
    try {
      // v2rayN UA: most panels then answer with a base64/plain link list rather than Clash YAML.
      const res = await fetch(sub.url, { headers: { "User-Agent": "v2rayN/7.0" }, connectTimeout: 15_000 });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { ok, errors, warning } = parseLinks(await res.text());
      // An empty/garbage response must not wipe the existing servers.
      if (!ok.length) throw new Error(`no valid links in response${errors.length ? `: ${errors[0]}` : ""}`);
      set((s) => ({ servers: [...s.servers.filter((x) => x.subscriptionId !== id), ...mergeServers(s.servers, ok, id)] }));
      patch({
        lastUpdated: Date.now(),
        lastError: warning ? [warning, ...errors].join(" ") : errors.length ? `${errors.length} link(s) skipped` : undefined,
        usage: parseUserinfo(res.headers.get("subscription-userinfo")),
      });
    } catch (e) {
      patch({ lastError: String(e) });
    } finally {
      set((s) => ({ refreshing: s.refreshing.filter((x) => x !== id) }));
    }
  },

  updateSubscription(id, p) {
    set((s) => ({ subscriptions: s.subscriptions.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  },

  removeSubscription(id) {
    set((s) => ({
      subscriptions: s.subscriptions.filter((x) => x.id !== id),
      servers: s.servers.filter((x) => x.subscriptionId !== id),
    }));
  },

  importLinks(text) {
    const { ok, errors, warning } = parseLinks(text);
    const known = new Set(get().servers.map((s) => s.raw));
    const fresh = ok.filter((l) => !known.has(l.raw) && known.add(l.raw));
    set({ servers: [...get().servers, ...fresh.map((l) => ({ ...l, id: crypto.randomUUID() }))] });
    return { added: fresh.length, skipped: ok.length - fresh.length, errors: warning ? [warning, ...errors] : errors };
  },

  removeServer(id) {
    set((s) => ({ servers: s.servers.filter((x) => x.id !== id) }));
  },

  async testLatency(ids) {
    set((s) => ({ testing: [...new Set([...s.testing, ...ids])] }));
    const queue = [...ids];
    // 8 at a time: hundreds of parallel probes would skew each other's timings.
    const worker = async () => {
      for (let id; (id = queue.shift());) {
        const latency = await delay(serverTag(id));
        set((s) => ({
          servers: s.servers.map((x) => (x.id === id ? { ...x, latency } : x)),
          testing: s.testing.filter((x) => x !== id),
        }));
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
  },

  async createProxy(serverId) {
    const server = get().servers.find((s) => s.id === serverId);
    if (!server) return;
    // Next port from 2080 that no proxy (even disabled) claims and nothing else on the machine holds.
    const used = new Set(get().proxies.map((p) => p.port));
    let port = 2080;
    while (used.has(port) || !(await invoke<boolean>("port_free", { port }))) port++;
    const proxy: Proxy = { id: crypto.randomUUID(), name: server.name, port, serverId, enabled: true, ruleSetIds: [] };
    set((s) => ({ proxies: [...s.proxies, proxy] }));
  },

  updateProxy(id, patch) {
    set((s) => ({ proxies: s.proxies.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  },

  removeProxy(id) {
    set((s) => ({ proxies: s.proxies.filter((p) => p.id !== id) }));
  },

  addRule(rule) {
    const id = crypto.randomUUID();
    set((s) => ({
      rules: [...s.rules, { ...rule, id }],
      proxies: s.proxies.map((p) => ({ ...p, ruleSetIds: [...p.ruleSetIds, id] })),
      settings: { ...s.settings, tunRuleIds: [...s.settings.tunRuleIds, id] },
    }));
  },

  updateRule(id, patch) {
    set((s) => ({ rules: s.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  },

  removeRule(id) {
    set((s) => ({
      rules: s.rules.filter((r) => r.id !== id),
      proxies: s.proxies.map((p) => ({ ...p, ruleSetIds: p.ruleSetIds.filter((x) => x !== id) })),
      settings: { ...s.settings, tunRuleIds: s.settings.tunRuleIds.filter((x) => x !== id) },
    }));
  },

  moveRule(from, to) {
    set((s) => {
      const rules = [...s.rules];
      rules.splice(to, 0, ...rules.splice(from, 1));
      return { rules };
    });
  },

  toggleRuleProxy(ruleId, proxyId) {
    set((s) => ({
      proxies: s.proxies.map((p) =>
        p.id !== proxyId
          ? p
          : { ...p, ruleSetIds: p.ruleSetIds.includes(ruleId) ? p.ruleSetIds.filter((x) => x !== ruleId) : [...p.ruleSetIds, ruleId] },
      ),
    }));
  },

  toggleRuleTun(ruleId) {
    const ids = get().settings.tunRuleIds;
    get().updateSettings({ tunRuleIds: ids.includes(ruleId) ? ids.filter((x) => x !== ruleId) : [...ids, ruleId] });
  },

  updateSettings(patch) {
    set((s) => ({ settings: { ...s.settings, ...patch } }));
  },

  setTun(on) {
    const { settings, proxies, servers } = get();
    let { tunServerId } = settings;
    if (on && tunServerId === undefined) {
      // The first enabled proxy's server, else the fastest tested one, else any.
      const fastest = servers.filter((s) => (s.latency ?? -1) > 0).sort((a, b) => a.latency! - b.latency!)[0];
      tunServerId = proxies.find((p) => p.enabled && servers.some((s) => s.id === p.serverId))?.serverId ?? fastest?.id ?? servers[0]?.id;
    }
    get().updateSettings({ tunEnabled: on, tunServerId });
  },
}));

// Failed refreshes don't set lastUpdated, so remember attempts to avoid retrying every minute.
const lastTry = new Map<string, number>();
function autoRefresh() {
  const { subscriptions, refreshSubscription } = useStore.getState();
  for (const s of subscriptions) {
    const last = Math.max(s.lastUpdated ?? 0, lastTry.get(s.id) ?? 0);
    if (s.autoRefreshHours > 0 && Date.now() - last > s.autoRefreshHours * 3_600_000) refreshSubscription(s.id);
  }
}

// Persist data on change (debounced). Write-then-rename so a crash never leaves a half-written file.
let timer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s, prev) => {
  const keys = ["servers", "subscriptions", "proxies", "rules", "settings"] as const;
  if (!s.loaded || keys.every((k) => s[k] === prev[k])) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const path = await dataFile();
      await mkdir(await appDataDir(), { recursive: true });
      const { servers, subscriptions, proxies, rules, settings } = useStore.getState();
      const data: Data = { servers, subscriptions, proxies, rules, settings };
      await writeTextFile(`${path}.tmp`, JSON.stringify(data, null, 2));
      await rename(`${path}.tmp`, path);
    } catch (e) {
      useStore.setState({ error: `Failed to save: ${e}` });
    }
  }, 300);
});

async function loadData() {
  const set = useStore.setState;
  const path = await dataFile();
  try {
    if (await exists(path)) set(DataSchema.parse(JSON.parse(await readTextFile(path))));
  } catch (e) {
    // Never overwrite a file we couldn't read: move it aside so the data survives.
    const backup = `${path}.broken-${Date.now()}`;
    await rename(path, backup).catch(() => {});
    set({ error: `Saved data was invalid and was moved to ${backup}: ${e}` });
  }
  set({ loaded: true });
  setInterval(autoRefresh, 60_000);
  autoRefresh();
}
