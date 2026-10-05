import { CLASH_API } from "./config";

const BASE = `http://${CLASH_API}`;

// Fresh per app session; sing-box is restarted with it on every start().
export const SECRET = crypto.randomUUID();

export const clashFetch = (path: string, init?: RequestInit) =>
  fetch(`${BASE}${path}`, { ...init, headers: { ...init?.headers, Authorization: `Bearer ${SECRET}` } });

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
