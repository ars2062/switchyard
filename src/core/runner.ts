import { invoke } from "@tauri-apps/api/core";
import { clash, SECRET, waitForVersion } from "./clash";
import { buildConfig } from "./config";
import { applyConfig } from "./singbox";
import { useStore } from "./store";

// Keeps sing-box running with a config derived from the store; re-applies when the derived JSON changes.
let applied = "";
let timer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
let again = false;
let started = false;

const setCore = (core: ReturnType<typeof useStore.getState>["core"]) => useStore.setState({ core });

export async function startRunner() {
  if (started) return; // StrictMode runs effects twice in dev
  started = true;
  while (!(await invoke<boolean>("port_free", { port: clash.port }))) clash.port++;
  schedule();
  useStore.subscribe((s, p) => {
    if (s.servers !== p.servers || s.proxies !== p.proxies || s.settings !== p.settings) schedule();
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
  const json = JSON.stringify(buildConfig(useStore.getState(), { secret: SECRET, clashPort: clash.port }), null, 2);
  try {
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
