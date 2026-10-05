import { Child, Command } from "@tauri-apps/plugin-shell";
import { appDataDir, join } from "@tauri-apps/api/path";
import { mkdir, writeTextFile } from "@tauri-apps/plugin-fs";

// The pid survives webview reloads (dev HMR), so a reload can still kill the old process.
const PID_KEY = "singbox-pid";

export async function start(config: object, onExit: (code: number | null) => void) {
  await stop();
  const dir = await appDataDir();
  await mkdir(dir, { recursive: true });
  const path = await join(dir, "config.json");
  await writeTextFile(path, JSON.stringify(config, null, 2));

  // Relative path + cwd: the absolute path has a space on macOS ("Application Support"), and fixed args keep the capability strict.
  const cmd = Command.sidecar("binaries/sing-box", ["run", "-c", "config.json"], { cwd: dir });
  cmd.stdout.on("data", (line) => console.log("[sing-box]", line));
  cmd.stderr.on("data", (line) => console.log("[sing-box]", line));
  cmd.on("close", ({ code }) => {
    sessionStorage.removeItem(PID_KEY);
    onExit(code);
  });
  const child = await cmd.spawn();
  sessionStorage.setItem(PID_KEY, String(child.pid));
}

export async function stop() {
  const pid = Number(sessionStorage.getItem(PID_KEY));
  sessionStorage.removeItem(PID_KEY);
  if (pid) await new Child(pid).kill().catch(() => {});
}
