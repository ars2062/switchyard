// Fresh per app session; sing-box is restarted with it whenever the config is applied.
export const SECRET = crypto.randomUUID();
// Picked once at startup (first free port from 9090) by the runner.
export const clash = { port: 9090 };

export const clashFetch = (path: string, init?: RequestInit) =>
  fetch(`http://127.0.0.1:${clash.port}${path}`, { ...init, headers: { ...init?.headers, Authorization: `Bearer ${SECRET}` } });

// sing-box needs a moment after spawn before the API listens.
export async function waitForVersion(tries = 20): Promise<{ version: string }> {
  for (let i = 0; ; i++) {
    try {
      const res = await clashFetch("/version");
      if (!res.ok) throw new Error(`clash api ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

/** Round-trip ms through the given outbound tag, or -1 on timeout/error. */
export async function delay(tag: string, timeout = 5000): Promise<number> {
  const url = encodeURIComponent("https://www.gstatic.com/generate_204");
  try {
    const res = await clashFetch(`/proxies/${encodeURIComponent(tag)}/delay?timeout=${timeout}&url=${url}`);
    return res.ok ? (await res.json()).delay : -1;
  } catch {
    return -1;
  }
}
