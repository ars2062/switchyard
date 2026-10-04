import { CLASH_API } from "./config";

const BASE = `http://${CLASH_API}`;

// sing-box needs a moment after spawn before the API listens.
export async function waitForVersion(tries = 20): Promise<{ version: string }> {
  for (let i = 0; ; i++) {
    try {
      return await (await fetch(`${BASE}/version`)).json();
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}
