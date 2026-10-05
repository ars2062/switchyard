import { Command, type Child } from "@tauri-apps/plugin-shell";
import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readTextFile, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { invoke } from "@tauri-apps/api/core";
import { pushLog } from "./logs";
import { OS } from "@/lib/os";

const BIN = "binaries/sing-box";
const RUN_ARGS = ["run", "-c", "config.json", "--disable-color"];

let child: Child | null = null;
let exited: Promise<void> | null = null;
let stopping = false;

/**
 * Validates `json` with `sing-box check` (unprivileged, also for TUN configs) and swaps it in as config.json.
 * Throws on rejection, leaving config.json and whatever runs on it untouched. Relative paths + cwd: the
 * absolute path has a space on macOS ("Application Support"), and fixed args keep the shell capability strict.
 */
export async function swapConfig(json: string) {
  const cwd = await appDataDir();
  await mkdir(cwd, { recursive: true });
  await writeTextFile(await join(cwd, "config.next.json"), json);
  const out = await Command.sidecar(BIN, ["check", "-c", "config.next.json", "--disable-color"], { cwd }).execute();
  if (out.code !== 0) throw new Error((out.stderr || out.stdout).trim());
  await rename(await join(cwd, "config.next.json"), await join(cwd, "config.json"));
}

/** (Re)starts the unprivileged sing-box on config.json. */
export async function runUser(onCrash: (msg: string) => void) {
  const cwd = await appDataDir();
  await stop();
  const cmd = Command.sidecar(BIN, RUN_ARGS, { cwd });
  const tail: string[] = [];
  const onLine = (line: string) => {
    pushLog("sing-box", line.trimEnd());
    tail.push(line);
    if (tail.length > 10) tail.shift();
  };
  cmd.stdout.on("data", onLine);
  cmd.stderr.on("data", onLine);
  let done!: () => void;
  exited = new Promise((r) => (done = r));
  cmd.on("close", ({ code }) => {
    child = null;
    done();
    if (!stopping) onCrash(`sing-box exited (code ${code})\n${tail.join("\n")}`);
  });
  child = await cmd.spawn();
}

/**
 * Kills a sing-box left over from a previous run (app crashed/killed, or a dev webview reload): it would
 * hold our ports. Matches our exact command line, which nothing else uses.
 */
export async function killStale() {
  // Both exit 0 only if something was killed. The Windows script must match the capability's fixed args exactly.
  const out =
    OS === "windows"
      ? await Command.create("kill-stale-win", ["-NoProfile", "-NonInteractive", "-Command", KILL_STALE_WIN]).execute()
      : await Command.create("pkill-singbox", ["-f", `sing-box ${RUN_ARGS.join(" ")}`]).execute();
  if (out.code === 0) await new Promise((r) => setTimeout(r, 500)); // let it release ports
}

const KILL_STALE_WIN =
  "$p = @(Get-CimInstance Win32_Process -Filter \"Name='sing-box.exe'\" | Where-Object { $_.CommandLine -like '*run -c config.json --disable-color*' }); " +
  "$p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; exit [int]($p.Count -eq 0)";

export async function stop() {
  if (!child) return;
  stopping = true;
  await child.kill().catch(() => {});
  await exited; // ports are released once it has exited
  child = exited = null;
  stopping = false;
}

/** Asks for the admin password and starts the root supervisor (src-tauri/src/tun.sh) on config.json. */
export async function startTun() {
  await stop(); // the root instance takes over the same ports
  await invoke("start_tun");
}

/** True while a root supervisor is running (it keeps tun.pid for its lifetime), even one from before an app restart. */
export async function tunRunning() {
  return exists(await join(await appDataDir(), "tun.pid"));
}

/** Asks the root supervisor to stop and waits until it (and so sing-box, and its ports) is gone. */
export async function stopTun() {
  await writeTextFile(await join(await appDataDir(), "tun.stop"), "");
  for (let i = 0; i < 60; i++) {
    if (!(await tunRunning())) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("The TUN supervisor didn't stop within 15s; quit Switchyard to stop it.");
}

/** Last lines of the root instance's log, for error messages. */
export async function tunLogTail(lines = 8) {
  const text = await readTextFile(await join(await appDataDir(), "tun.log")).catch(() => "");
  return text.trim().split("\n").slice(-lines).join("\n");
}
