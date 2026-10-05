import { fetch } from "@tauri-apps/plugin-http";
import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, rename, writeFile } from "@tauri-apps/plugin-fs";

// We download remote rule-sets ourselves and hand sing-box local files: sing-box refuses to start at all
// if a remote rule-set is unreachable at startup.

const fileFor = (url: string) => `rulesets/${url.replace(/^https?:\/\//, "").replace(/[^A-Za-z0-9.-]/g, "_")}`;

/**
 * Returns url -> path (relative to the app data dir) for every URL available on disk, downloading missing
 * ones: direct first, then through `viaPort` (one of our running mixed proxies) if given.
 * ponytail: downloaded once and kept forever; add a periodic refresh if lists go stale.
 */
export async function ensureRuleSets(urls: string[], viaPort?: number) {
  const dir = await appDataDir();
  await mkdir(await join(dir, "rulesets"), { recursive: true });
  const files: Record<string, string> = {};
  const errors: string[] = [];
  for (const url of urls) {
    const rel = fileFor(url);
    const abs = await join(dir, rel);
    try {
      if (!(await exists(abs))) {
        await writeFile(`${abs}.tmp`, await download(url, viaPort));
        await rename(`${abs}.tmp`, abs);
      }
      files[url] = rel;
    } catch (e) {
      errors.push(`${url}: ${e}`);
    }
  }
  return { files, errors };
}

async function download(url: string, viaPort?: number) {
  const get = async (proxy?: string) => {
    const res = await fetch(url, { connectTimeout: 10_000, ...(proxy && { proxy: { all: proxy } }) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // Binary rule-sets start with "SRS"; anything else (captive portal page, HTML error) would break the config.
    if (String.fromCharCode(...bytes.slice(0, 3)) !== "SRS") throw new Error("not a binary sing-box rule-set (.srs)");
    return bytes;
  };
  try {
    return await get();
  } catch (e) {
    if (!viaPort) throw e;
    return await get(`http://127.0.0.1:${viaPort}`);
  }
}
