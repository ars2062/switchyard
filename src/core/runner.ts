import { invoke } from "@tauri-apps/api/core";
import { clash, SECRET, waitForVersion } from "./clash";
import { buildConfig } from "./config";
import { ensureRuleSets } from "./rulesets";
import { applyConfig, killStale } from "./singbox";
import { useStore } from "./store";

// Keeps sing-box running with a config derived from the store; re-applies when the derived JSON changes.
let applied = "";
let timer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
let again = false;
let starting: Promise<void> | null = null;
let retriedViaProxy = false;

const setCore = (core: ReturnType<typeof useStore.getState>["core"]) => useStore.setState({ core });

/** Resolves once the Clash API port is chosen. Shared promise: StrictMode runs effects twice in dev. */
export function startRunner() {
  return (starting ??= init());
}

async function init() {
  await killStale().catch((e) => console.error("stale sing-box cleanup failed", e));
  while (!(await invoke<boolean>("port_free", { port: clash.port }))) clash.port++;
  schedule();
  useStore.subscribe((s, p) => {
    if (s.servers !== p.servers || s.proxies !== p.proxies || s.rules !== p.rules || s.settings !== p.settings) schedule();
  });
}

/** Force a restart even if the config is unchanged (e.g. after a crash). */
export function restartCore() {
  applied = "";
  schedule();
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(apply, 400);
}

async function apply() {
  if (busy) return void (again = true);
  busy = true;
  try {
    const state = useStore.getState();
    const urls = [
      ...new Set(state.rules.flatMap((r) => (r.enabled ? r.conditions.filter((c) => c.kind === "rule_set").map((c) => c.value) : []))),
    ];
    // If direct download fails (e.g. GitHub blocked), retry through one of our own proxies once sing-box is up.
    const viaPort = state.core.running ? state.proxies.find((p) => p.enabled)?.port : undefined;
    const { files, errors } = await ensureRuleSets(urls, viaPort);
    useStore.setState({ ruleSetErrors: errors });
    if (errors.length && !viaPort && !retriedViaProxy && state.proxies.some((p) => p.enabled)) {
      retriedViaProxy = true;
      again = true; // the affected rules are skipped this round; retry after sing-box starts
    }
    const json = JSON.stringify(buildConfig(state, { secret: SECRET, clashPort: clash.port, ruleSetFiles: files }), null, 2);
    if (json !== applied) {
      await applyConfig(json, (msg) => {
        applied = ""; // next change (or Restart) retries
        setCore({ running: false, error: msg });
      });
      applied = json;
      const { version } = await waitForVersion();
      setCore({ running: true, version });
    }
  } catch (e) {
    // Rejected by `sing-box check`: the previous instance (if any) is still running untouched.
    const { core } = useStore.getState();
    setCore({ ...core, error: `Config rejected, ${core.running ? "previous config still running" : "sing-box not running"}:\n${e}` });
  } finally {
    busy = false;
    if (again) {
      again = false;
      schedule();
    }
  }
}
