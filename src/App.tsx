import { useEffect, useState } from "react";
import { Cable, FileText, Globe, Network, Rss, Server, Settings, Split, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useStore } from "./core/store";
import { restartCore, startRunner } from "./core/runner";
import { startLive } from "./core/live";
import { startTray } from "./core/tray";
import { ConnectionsPage } from "./pages/Connections";
import { SettingsPage } from "./pages/Settings";
import { LogsPage } from "./pages/Logs";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ProxiesPage } from "./pages/Proxies";
import { RulesPage } from "./pages/Rules";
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
  const { loaded, error, load, core, proxies, settings, updateSettings } = useStore();
  const active = proxies.filter((p) => p.enabled).length;

  useEffect(() => {
    load()
      .then(startRunner) // picks the Clash API port, which the live feed needs
      .then(() => {
        startLive();
        startTray().catch((e) => console.error("tray unavailable", e));
      });
  }, [load]);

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
            <span className={cn("size-2 shrink-0 rounded-full", core.running ? "bg-green-500" : "bg-destructive")} />
            <span>
              {core.tunStarting
                ? "Starting TUN…"
                : core.running
                  ? `sing-box ${core.version} · ${active} proxy(s) on${core.tun ? " · TUN" : ""}`
                  : "sing-box stopped"}
            </span>
          </div>
          {core.error && (
            <Button size="sm" variant="outline" className="w-full" onClick={restartCore}>
              Restart
            </Button>
          )}
        </div>
      </aside>
      <main className="flex-1 overflow-auto p-6">
        {settings.tunEnabled && (core.tun || core.tunStarting) && (
          <div className="mb-4 flex items-center gap-3 rounded-md border border-green-600/40 bg-green-600/5 p-2 px-3 text-sm">
            <span className="flex-1">
              {core.tunStarting
                ? "Starting TUN mode, waiting for your admin password…"
                : "TUN mode is on: all system traffic goes through Switchyard."}
            </span>
            <Button size="sm" variant="outline" onClick={() => updateSettings({ tunEnabled: false })}>
              Turn off TUN
            </Button>
          </div>
        )}
        {core.error && (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-md border border-destructive/50 p-3 text-destructive">
            <pre className="flex-1 text-xs whitespace-pre-wrap">{core.error}</pre>
            <Button
              size="sm"
              variant="ghost"
              className="h-6"
              onClick={() => useStore.setState((s) => ({ core: { ...s.core, error: undefined } }))}
            >
              Dismiss
            </Button>
          </div>
        )}
        {error && (
          <div role="alert" className="mb-4 rounded-md border border-destructive/50 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
        <h1 className="mb-4 text-xl font-semibold">{page}</h1>
        <ErrorBoundary key={page}>
          {!loaded ? null : page === "Servers" ? (
            <ServersPage />
          ) : page === "Subscriptions" ? (
            <SubscriptionsPage />
          ) : page === "Proxies" ? (
            <ProxiesPage />
          ) : page === "Rules" ? (
            <RulesPage />
          ) : page === "Connections" ? (
            <ConnectionsPage />
          ) : page === "Settings" ? (
            <SettingsPage />
          ) : (
            <LogsPage />
          )}
        </ErrorBoundary>
      </main>
    </div>
  );
}
