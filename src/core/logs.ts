import { create } from "zustand";

export interface LogLine {
  id: number;
  source: "sing-box" | "app";
  level: string; // trace | debug | info | warn | error
  text: string;
}

const MAX = 2000;
export const LEVELS = ["trace", "debug", "info", "warn", "error"] as const;

/** Level from a sing-box line ("… INFO [123] …"); FATAL/PANIC count as error. */
export function levelOf(text: string) {
  const m = text.match(/\b(TRACE|DEBUG|INFO|WARN|ERROR|FATAL|PANIC)\b/);
  const l = m?.[1].toLowerCase() ?? "info";
  return l === "fatal" || l === "panic" ? "error" : l;
}

export const useLogs = create<{ lines: LogLine[] }>(() => ({ lines: [] }));

// Batched: at debug level sing-box can emit hundreds of lines per second.
let pending: LogLine[] = [];
let nextId = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function pushLog(source: LogLine["source"], text: string, level = levelOf(text)) {
  pending.push({ id: nextId++, source, level, text });
  timer ??= setTimeout(() => {
    useLogs.setState((s) => ({ lines: [...s.lines, ...pending].slice(-MAX) }));
    pending = [];
    timer = undefined;
  }, 250);
}

export const clearLogs = () => useLogs.setState({ lines: [] });
