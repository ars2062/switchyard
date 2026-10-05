import { invoke } from "@tauri-apps/api/core";
import { clash, clashFetch, SECRET, waitForVersion } from "./clash";
import { buildConfig } from "./config";
import { ensureRuleSets } from "./rulesets";
import { killStale, runUser, startTun, stopTun, swapConfig, tunLogTail, tunRunning } from "./singbox";
import { useStore } from "./store";
import { pushLog } from "./logs";

// Keeps sing-box running with a config derived from the store; re-applies when the derived JSON changes.
let applied = "";
let timer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
let again = false;
let starting: Promise<void> | null = null;
let retriedViaProxy = false;
let tunActive = false; // a root supervisor is running (started or adopted by us)

const setCore = (core: ReturnType<typeof useStore.getState>["core"]) => {
  if (core.error && core.error !== useStore.getState().core.error) pushLog("app", core.error, "error");
  useStore.setState({ core });
};

/** Resolves once the Clash API port is chosen. Shared promise: StrictMode runs effects twice in dev. */
export function startRunner() {
  return (starting ??= init());
}

async function init() {
  await killStale().catch((e) => console.error("stale sing-box cleanup failed", e));
  // A root supervisor from before an app/webview restart: adopt it. Our next config write makes it hot-reload
  // with this session's secret, rather than prompting again and colliding with it on the ports.
  tunActive = await tunRunning();
  if (tunActive) pushLog("app", "Adopted the running TUN session");
  else while (!(await invoke<boolean>("port_free", { port: clash.port }))) clash.port++;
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
    errors.forEach((e) => pushLog("app", `Rule-set download failed: ${e}`, "warn"));
    if (errors.length && !viaPort && !retriedViaProxy && state.proxies.some((p) => p.enabled)) {
      retriedViaProxy = true;
      again = true; // the affected rules are skipped this round; retry after sing-box starts
    }
    const json = JSON.stringify(buildConfig(state, { secret: SECRET, clashPort: clash.port, ruleSetFiles: files }), null, 2);
    if (json === applied) return;

    if (!state.settings.tunEnabled && tunActive) {
      // Stop the root instance before touching config.json: its supervisor hot-reloads on every change, so it
      // would otherwise briefly run the normal-mode config as root and hold our ports.
      tunActive = false;
      await stopTun(); // throws if it won't stop: don't start a second instance onto its ports
      pushLog("app", "TUN stopped");
    }

    try {
      await swapConfig(json);
    } catch (e) {
      // Rejected by `sing-box check`: whatever is running keeps its previous config.
      const { core } = useStore.getState();
      setCore({ ...core, error: `Config rejected, ${core.running ? "previous config still running" : "sing-box not running"}:\n${e}` });
      return;
    }
    applied = json;
    pushLog("app", `Config applied (${state.settings.tunEnabled ? "TUN" : "normal"} mode)`);

    if (state.settings.tunEnabled) {
      const first = !tunActive;
      if (first) {
        setCore({ running: false, tunStarting: true });
        try {
          await startTun();
        } catch (e) {
          return disableTun(`TUN not started: ${e}`); // e.g. password dialog cancelled
        }
        tunActive = true;
        pushLog("app", "TUN supervisor started (root)");
      } // otherwise the root supervisor hot-reloads config.json within ~1s
      try {
        // First start may sit behind a password prompt (pkexec on Linux returns before it's answered).
        setCore({ running: true, version: (await waitForVersion(first ? 240 : 20)).version, tun: true });
      } catch {
        return disableTun(`TUN didn't start (prompt denied or sing-box failed):\n${await tunLogTail()}`);
      }
    } else {
      // Belt and braces: give whatever held the API port (e.g. the just-stopped root instance) a moment to let go.
      for (let i = 0; i < 12 && !(await invoke<boolean>("port_free", { port: clash.port })); i++)
        await new Promise((r) => setTimeout(r, 250));
      await runUser((msg) => {
        applied = ""; // next change (or Restart) retries
        setCore({ running: false, error: msg });
      });
      setCore({ running: true, version: (await waitForVersion()).version });
    }
  } catch (e) {
    applied = ""; // retry on the next change or Restart
    setCore({ running: false, error: String(e) });
  } finally {
    busy = false;
    if (again) {
      again = false;
      schedule();
    }
  }
}

/** Turns TUN off (falls back to the unprivileged instance on the next apply) and reports why. */
async function disableTun(reason: string) {
  if (tunActive) await stopTun().catch((e) => pushLog("app", String(e), "error"));
  tunActive = false;
  applied = "";
  useStore.getState().updateSettings({ tunEnabled: false });
  setCore({ running: false, error: reason });
}

// The root instance isn't our child, so we can't get its exit event: poll it instead.
// Two misses in a row, since the API blinks during a hot reload.
let misses = 0;
setInterval(async () => {
  if (!tunActive || busy) return void (misses = 0);
  const ok = await clashFetch("/version").then(
    (r) => r.ok,
    () => false,
  );
  misses = ok ? 0 : misses + 1;
  if (misses >= 2) disableTun(`TUN stopped unexpectedly:\n${await tunLogTail()}`);
}, 3000);
