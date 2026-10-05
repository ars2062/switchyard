import { Command } from "@tauri-apps/plugin-shell";
import { convertFileSrc } from "@tauri-apps/api/core";
import { appDataDir, homeDir, join } from "@tauri-apps/api/path";
import { readDir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import macScript from "./list-apps.jxa?raw";
import winScript from "./list-apps.ps1?raw";
import { basename, OS } from "@/lib/os";
import type { Condition } from "./store";

export interface PickItem {
  key: string;
  label: string;
  detail: string;
  icon?: string;
  condition: Condition;
}

// These argument lists must match src-tauri/capabilities/default.json exactly (the shell plugin allows fixed args only).
const PS_ARGS = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"];
const WIN_PROCESSES = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process | Where-Object Path | Select-Object -ExpandProperty Path -Unique";

const byLabel = (a: PickItem, b: PickItem) => a.label.localeCompare(b.label);

/**
 * Installed GUI apps. macOS: .app bundles (matched by bundle path). Windows: Start Menu shortcuts (matched by
 * exe path). Linux: .desktop entries (matched by process name).
 */
export async function listApps(): Promise<PickItem[]> {
  return (OS === "macos" ? await macApps() : OS === "windows" ? await windowsApps() : await linuxApps()).sort(byLabel);
}

async function windowsApps(): Promise<PickItem[]> {
  const cwd = await appDataDir();
  await writeTextFile(await join(cwd, "list-apps.ps1"), winScript);
  const out = await Command.create("powershell-list-apps", [...PS_ARGS, "-File", "list-apps.ps1"], { cwd }).execute();
  if (out.code !== 0) throw new Error(out.stderr);
  const apps: { name: string; path: string; icon: string | null; processName: string | null }[] = JSON.parse(out.stdout || "[]");
  return apps.map((a) => ({
    key: a.processName ?? a.path,
    label: a.name,
    detail: a.processName ?? a.path,
    icon: a.icon ? convertFileSrc(a.icon) : undefined,
    condition: a.processName ? { kind: "process_name", value: a.processName } : { kind: "process_path", value: a.path },
  }));
}

async function macApps(): Promise<PickItem[]> {
  const cwd = await appDataDir();
  await writeTextFile(await join(cwd, "list-apps.js"), macScript);
  const out = await Command.create("osascript", ["-l", "JavaScript", "list-apps.js"], { cwd }).execute();
  if (out.code !== 0) throw new Error(out.stderr);
  const apps: { name: string; path: string; icon: string }[] = JSON.parse(out.stdout);
  return apps.map((a) => ({
    key: a.path,
    label: a.name,
    detail: a.path,
    icon: convertFileSrc(a.icon),
    condition: { kind: "process_path", value: a.path },
  }));
}

async function linuxApps(): Promise<PickItem[]> {
  const home = await homeDir();
  const desktopDirs = [
    "/usr/share/applications",
    "/usr/local/share/applications",
    `${home}/.local/share/applications`,
    "/var/lib/flatpak/exports/share/applications",
    `${home}/.local/share/flatpak/exports/share/applications`,
    "/var/lib/snapd/desktop/applications",
  ];
  const iconDirs = [
    ...["/usr/share/icons/hicolor", `${home}/.local/share/icons/hicolor`, "/var/lib/flatpak/exports/share/icons/hicolor"].flatMap((base) =>
      ["64x64", "48x48", "128x128", "256x256", "scalable"].map((size) => `${base}/${size}/apps`),
    ),
    "/usr/share/pixmaps",
  ];
  const list = async (dir: string) => (await readDir(dir).catch(() => [])).map((e) => e.name);

  // Icon name -> file, first match wins (preferred sizes first). xpm doesn't render in the webview.
  const icons = new Map<string, string>();
  for (const dir of iconDirs)
    for (const name of await list(dir)) {
      const key = name.replace(/\.(png|svg)$/, "");
      if (key !== name && !icons.has(key)) icons.set(key, `${dir}/${name}`);
    }

  const items = new Map<string, PickItem>();
  for (const dir of desktopDirs)
    for (const name of await list(dir)) {
      if (!name.endsWith(".desktop")) continue;
      const entry = parseDesktopEntry(await readTextFile(`${dir}/${name}`).catch(() => ""));
      if (!entry || items.has(entry.exe)) continue;
      const icon = entry.icon?.startsWith("/") ? entry.icon : entry.icon && icons.get(entry.icon.replace(/\.(png|svg)$/, ""));
      items.set(entry.exe, {
        key: entry.exe,
        label: entry.name,
        detail: entry.exe,
        icon: icon ? convertFileSrc(icon) : undefined,
        condition: { kind: "process_name", value: entry.exe },
      });
    }
  return [...items.values()];
}

/** Parses the [Desktop Entry] group of a .desktop file; null for hidden/non-app entries. */
export function parseDesktopEntry(text: string) {
  const f: Record<string, string> = {};
  let main = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("[")) main = line === "[Desktop Entry]";
    const i = line.indexOf("=");
    if (main && i > 0) f[line.slice(0, i).trim()] ??= line.slice(i + 1).trim();
  }
  if (f.Type !== "Application" || f.NoDisplay === "true" || f.Hidden === "true" || !f.Exec || !f.Name) return null;

  const tokens = (f.Exec.match(/"[^"]*"|\S+/g) ?? []).map((t) => t.replace(/^"|"$/g, ""));
  let i = 0;
  if (basename(tokens[0]) === "env") for (i = 1; tokens[i]?.includes("="); i++); // skip `env VAR=x`
  let exe = basename(tokens[i] ?? "");
  // Flatpak wrappers: the sandboxed process is named after --command.
  if (exe === "flatpak") exe = basename(tokens.find((t) => t.startsWith("--command="))?.slice(10) ?? exe);
  return exe ? { name: f.Name, exe, icon: f.Icon as string | undefined } : null;
}

/** Executable path -> rule condition: the whole bundle for macOS .app processes (covers helpers), else the process name. */
export function conditionForPath(path: string): Condition {
  const bundle = OS === "macos" ? path.match(/^(.*?\.app)\//)?.[1] : undefined;
  return bundle ? { kind: "process_path", value: bundle } : { kind: "process_name", value: basename(path) };
}

/** Running executables. Processes inside a macOS .app collapse to the bundle (matched by bundle path). */
export async function listProcesses(): Promise<PickItem[]> {
  const out =
    OS === "macos"
      ? await Command.create("ps-mac", ["-axo", "comm="]).execute()
      : OS === "windows"
        ? await Command.create("ps-win", ["-NoProfile", "-NonInteractive", "-Command", WIN_PROCESSES]).execute()
        : await Command.create("ps-linux", ["-eo", "args="]).execute();
  const items = new Map<string, PickItem>();
  for (const raw of out.stdout.split(/\r?\n/)) {
    // macOS `comm` and Windows `Path` are full paths that may contain spaces; Linux `args` is the command line.
    const path = OS === "linux" ? raw.trim().split(/\s+/)[0] : raw.trim();
    const system =
      OS === "windows" ? !/^[a-z]:\\/i.test(path) || /^[a-z]:\\windows\\/i.test(path) : !path.startsWith("/") || /^\/(System|usr\/libexec|usr\/sbin|sbin)\//.test(path);
    if (system) continue;
    const condition = conditionForPath(path);
    const label = condition.kind === "process_path" ? basename(condition.value).slice(0, -4) : condition.value;
    items.set(condition.value, { key: condition.value, label, detail: condition.kind === "process_path" ? condition.value : path, condition });
  }
  return [...items.values()].sort(byLabel);
}
