import { useState } from "react";
import { Cable, FileText, Globe, Network, Rss, Server, Settings, Split, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildConfig, MIXED_PORT } from "./core/config";
import { start, stop } from "./core/singbox";
import { SECRET, waitForVersion } from "./core/clash";

const PAGES: [string, LucideIcon][] = [
  ["Servers", Server],
  ["Subscriptions", Rss],
  ["Proxies", Cable],
  ["Rules", Split],
  ["Connections", Network],
  ["Logs", FileText],
  ["Settings", Settings],
];

// Phase 1 test outbound; "direct" works out of the box. Replaced by real servers in phase 2.
const DEFAULT_OUTBOUND = `{ "type": "direct" }`;

export default function App() {
  const [page, setPage] = useState("Servers");
  const [outbound, setOutbound] = useState(DEFAULT_OUTBOUND);
  const [status, setStatus] = useState<{ running: boolean; text: string }>({ running: false, text: "stopped" });

  async function onStart() {
    try {
      setStatus({ running: false, text: "starting…" });
      await start(buildConfig(JSON.parse(outbound), SECRET), (code) =>
        setStatus({ running: false, text: `exited (code ${code})` }),
      );
      const { version } = await waitForVersion();
      setStatus({ running: true, text: `sing-box ${version} · 127.0.0.1:${MIXED_PORT}` });
    } catch (e) {
      setStatus({ running: false, text: `error: ${e}` });
    }
  }

  async function onStop() {
    await stop();
    setStatus({ running: false, text: "stopped" });
  }

  return (
    <div className="flex h-screen bg-background text-foreground">
      <aside className="flex w-52 flex-col border-r bg-muted/40 p-3">
        <div className="mb-4 flex items-center gap-2 px-2 font-semibold">
          <Globe className="size-5" /> Switchyard
        </div>
        <nav className="flex flex-col gap-1">
          {PAGES.map(([name, Icon]) => (
            <button
              key={name}
              onClick={() => setPage(name)}
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent",
                page === name && "bg-accent font-medium",
              )}
            >
              <Icon className="size-4" /> {name}
            </button>
          ))}
        </nav>
        <div className="mt-auto space-y-2 px-2 text-xs">
          <div className="flex items-center gap-2" role="status">
            <span className={cn("size-2 shrink-0 rounded-full", status.running ? "bg-green-500" : "bg-muted-foreground")} />
            <span className="break-all">{status.text}</span>
          </div>
          <Button size="sm" className="w-full" variant={status.running ? "outline" : "default"} onClick={status.running ? onStop : onStart}>
            {status.running ? "Stop" : "Start"}
          </Button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto p-6">
        <h1 className="mb-4 text-xl font-semibold">{page}</h1>
        {page === "Servers" ? (
          <label className="block space-y-2 text-sm">
            <span>Test outbound (sing-box JSON)</span>
            <textarea
              rows={10}
              value={outbound}
              onChange={(e) => setOutbound(e.target.value)}
              className="w-full rounded-md border bg-background p-2 font-mono text-xs"
            />
          </label>
        ) : (
          <p className="text-sm text-muted-foreground">Coming in a later phase.</p>
        )}
      </main>
    </div>
  );
}
