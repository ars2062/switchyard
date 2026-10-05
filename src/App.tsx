import { useEffect, useState } from "react";
import { Cable, FileText, Globe, Network, Rss, Server, Settings, Split, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildConfig, MIXED_PORT } from "./core/config";
import { start, stop } from "./core/singbox";
import { SECRET, waitForVersion } from "./core/clash";
import { useStore } from "./core/store";
import { ServersPage } from "./pages/Servers";
import { SubscriptionsPage } from "./pages/Subscriptions";

const PAGES: [string, LucideIcon][] = [
  ["Servers", Server],
  ["Subscriptions", Rss],
  ["Proxies", Cable],
  ["Rules", Split],
  ["Connections", Network],
  ["Logs", FileText],
  ["Settings", Settings],
];

export default function App() {
  const [page, setPage] = useState("Servers");
  const { loaded, error, load, servers, activeServerId } = useStore();
  const active = servers.find((s) => s.id === activeServerId);
  const [status, setStatus] = useState<{ running: boolean; text: string }>({ running: false, text: "stopped" });

  useEffect(() => {
    load();
  }, [load]);

  async function onStart() {
    try {
      setStatus({ running: false, text: "starting…" });
      await start(buildConfig(active?.outbound ?? { type: "direct" }, SECRET), (code) =>
        setStatus({ running: false, text: `exited (code ${code})` }),
      );
      const { version } = await waitForVersion();
      setStatus({ running: true, text: `sing-box ${version} · 127.0.0.1:${MIXED_PORT} → ${active?.name ?? "direct"}` });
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
        {error && (
          <div role="alert" className="mb-4 rounded-md border border-destructive/50 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
        <h1 className="mb-4 text-xl font-semibold">{page}</h1>
        {!loaded ? null : page === "Servers" ? (
          <ServersPage />
        ) : page === "Subscriptions" ? (
          <SubscriptionsPage />
        ) : (
          <p className="text-sm text-muted-foreground">Coming in a later phase.</p>
        )}
      </main>
    </div>
  );
}
