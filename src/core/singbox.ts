import { Child, Command } from "@tauri-apps/plugin-shell";
import { appDataDir, join } from "@tauri-apps/api/path";
import { mkdir, rename, writeTextFile } from "@tauri-apps/plugin-fs";

const BIN = "binaries/sing-box";
// The pid survives webview reloads (dev HMR), so a reload can still kill the old process.
const PID_KEY = "singbox-pid";

let exited: Promise<void> | null = null;
let stopping = false;

/**
 * Validates `json` with `sing-box check`; on failure throws (the running instance is untouched).
 * On success swaps it in and restarts sing-box. Relative paths + cwd: the absolute path has a space on
 * macOS ("Application Support"), and fixed args keep the shell capability strict.
 */
export async function applyConfig(json: string, onCrash: (msg: string) => void) {
  const cwd = await appDataDir();
  await mkdir(cwd, { recursive: true });
  await writeTextFile(await join(cwd, "config.next.json"), json);
  const out = await Command.sidecar(BIN, ["check", "-c", "config.next.json", "--disable-color"], { cwd }).execute();
  if (out.code !== 0) throw new Error((out.stderr || out.stdout).trim());
  await rename(await join(cwd, "config.next.json"), await join(cwd, "config.json"));

  await stop();
  const cmd = Command.sidecar(BIN, ["run", "-c", "config.json", "--disable-color"], { cwd });
  const tail: string[] = [];
  const onLine = (line: string) => {
    console.log("[sing-box]", line);
    tail.push(line);
    if (tail.length > 10) tail.shift();
  };
  cmd.stdout.on("data", onLine);
  cmd.stderr.on("data", onLine);
  let done!: () => void;
  exited = new Promise((r) => (done = r));
  cmd.on("close", ({ code }) => {
    sessionStorage.removeItem(PID_KEY);
    done();
    if (!stopping) onCrash(`sing-box exited (code ${code})\n${tail.join("\n")}`);
  });
  const child = await cmd.spawn();
  sessionStorage.setItem(PID_KEY, String(child.pid));
}

export async function stop() {
  const pid = Number(sessionStorage.getItem(PID_KEY));
  if (!pid) return;
  stopping = true;
  await new Child(pid).kill().catch(() => {});
  // Wait for the exit so the ports are released before the next start. After a webview reload we
  // don't have the close event any more, so just give it a moment.
  await (exited ?? new Promise((r) => setTimeout(r, 300)));
  exited = null;
  stopping = false;
}
