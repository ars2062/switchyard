import { create } from "zustand";
import { z } from "zod";
import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readTextFile, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { parseLinks, PROTOCOLS } from "./links";

const ServerSchema = z.object({
  id: z.string(),
  name: z.string(),
  protocol: z.enum(PROTOCOLS),
  raw: z.string(),
  outbound: z.record(z.string(), z.unknown()),
  subscriptionId: z.string().optional(),
  latency: z.number().optional(),
});
// Persisted shape; later phases add subscriptions, proxies, rules, settings.
const DataSchema = z.object({ servers: z.array(ServerSchema).default([]) });

export type Server = z.infer<typeof ServerSchema>;
type Data = z.infer<typeof DataSchema>;

interface Store extends Data {
  loaded: boolean;
  error?: string;
  /** In-memory only: the server Start uses until proxies exist (phase 4). */
  activeServerId?: string;
  load(): Promise<void>;
  importLinks(text: string): { added: number; skipped: number; errors: string[] };
  removeServer(id: string): void;
  setActive(id: string): void;
}

const dataFile = async () => join(await appDataDir(), "state.json");

export const useStore = create<Store>()((set, get) => ({
  servers: [],
  loaded: false,

  async load() {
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
  },

  importLinks(text) {
    const { ok, errors } = parseLinks(text);
    const known = new Set(get().servers.map((s) => s.raw));
    const fresh = ok.filter((l) => !known.has(l.raw) && known.add(l.raw));
    set({ servers: [...get().servers, ...fresh.map((l) => ({ ...l, id: crypto.randomUUID() }))] });
    return { added: fresh.length, skipped: ok.length - fresh.length, errors };
  },

  removeServer(id) {
    set((s) => ({ servers: s.servers.filter((x) => x.id !== id), activeServerId: s.activeServerId === id ? undefined : s.activeServerId }));
  },

  setActive(id) {
    set({ activeServerId: id });
  },
}));

// Persist data on change (debounced). Write-then-rename so a crash never leaves a half-written file.
let timer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s, prev) => {
  if (!s.loaded || s.servers === prev.servers) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const path = await dataFile();
      await mkdir(await appDataDir(), { recursive: true });
      const data: Data = { servers: useStore.getState().servers };
      await writeTextFile(`${path}.tmp`, JSON.stringify(data, null, 2));
      await rename(`${path}.tmp`, path);
    } catch (e) {
      useStore.setState({ error: `Failed to save: ${e}` });
    }
  }, 300);
});
