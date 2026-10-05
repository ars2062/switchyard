import { Command, type Child } from "@tauri-apps/plugin-shell";
import { appDataDir, join } from "@tauri-apps/api/path";
import { mkdir, rename, writeTextFile } from "@tauri-apps/plugin-fs";

const BIN = "binaries/sing-box";
const RUN_ARGS = ["run", "-c", "config.json", "--disable-color"];

let child: Child | null = null;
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
  const cmd = Command.sidecar(BIN, RUN_ARGS, { cwd });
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
  const out = await Command.create("pkill-singbox", ["-f", `sing-box ${RUN_ARGS.join(" ")}`]).execute();
  if (out.code === 0) await new Promise((r) => setTimeout(r, 500)); // something was killed: let it release ports
}

export async function stop() {
  if (!child) return;
  stopping = true;
  await child.kill().catch(() => {});
  await exited; // ports are released once it has exited
  child = exited = null;
  stopping = false;
}
