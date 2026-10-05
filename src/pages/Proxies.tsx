import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useStore, type Proxy } from "@/core/store";
import { proxyTag } from "@/core/config";
import { useLive } from "@/core/live";
import { fmtSpeed } from "@/lib/format";

export function ProxiesPage() {
  const { proxies, servers, updateProxy, removeProxy } = useStore();
  const [copied, setCopied] = useState<string | null>(null);
  const speed = useLive((s) => s.speed);

  async function copy(id: string, port: number) {
    await navigator.clipboard.writeText(`127.0.0.1:${port}`);
    setCopied(id);
    setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
  }

  if (!proxies.length) {
    return <p className="text-sm text-muted-foreground">No proxies yet. Use "Create proxy" on a server in the Servers page.</p>;
  }

  return (
    <ul className="divide-y rounded-md border">
      {proxies.map((p) => {
        const server = servers.find((s) => s.id === p.serverId);
        return (
          <li key={p.id} className="flex items-center gap-3 px-3 py-2">
            <Switch checked={p.enabled} onCheckedChange={(enabled) => updateProxy(p.id, { enabled })} aria-label="Enabled" />
            <Input
              className="h-8 w-48 border-transparent px-1 font-medium shadow-none hover:border-input"
              value={p.name}
              aria-label="Proxy name"
              onChange={(e) => updateProxy(p.id, { name: e.target.value })}
            />
            <PortInput proxy={p} />
            <Button variant="outline" size="icon" onClick={() => copy(p.id, p.port)} title={`Copy 127.0.0.1:${p.port}`}>
              {copied === p.id ? <Check /> : <Copy />}
            </Button>
            <select
              className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
              value={server ? p.serverId : ""}
              aria-label="Server"
              onChange={(e) => updateProxy(p.id, { serverId: e.target.value })}
            >
              {!server && <option value="">⚠ server removed, pick another</option>}
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <span className="w-24 text-right font-mono text-xs leading-tight text-muted-foreground tabular-nums">
              ↑ {fmtSpeed(speed[proxyTag(p.id)]?.up ?? 0)}
              <br />↓ {fmtSpeed(speed[proxyTag(p.id)]?.down ?? 0)}
            </span>
            <Button size="icon" variant="ghost" aria-label="Delete proxy" onClick={() => removeProxy(p.id)}>
              <Trash2 />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/** Commits on Enter/blur after validating: range, unique among proxies, and free on the machine. */
function PortInput({ proxy }: { proxy: Proxy }) {
  const { proxies, updateProxy } = useStore();
  const [value, setValue] = useState(String(proxy.port));
  const [error, setError] = useState("");

  async function commit() {
    const port = Number(value);
    if (port === proxy.port) return setError("");
    const problem =
      !Number.isInteger(port) || port < 1024 || port > 65535
        ? "Use a port between 1024 and 65535"
        : proxies.some((p) => p.id !== proxy.id && p.port === port)
          ? "Another proxy uses this port"
          : !(await invoke<boolean>("port_free", { port }))
            ? "Port is in use by another program"
            : "";
    setError(problem);
    if (!problem) updateProxy(proxy.id, { port });
  }

  return (
    <div className="flex items-center gap-1">
      <span className="font-mono text-xs text-muted-foreground">127.0.0.1:</span>
      <Input
        className={cn("h-8 w-20 font-mono", error && "border-destructive")}
        inputMode="numeric"
        aria-label="Port"
        aria-invalid={!!error}
        title={error || "Port"}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setValue(String(proxy.port));
            setError("");
          }
        }}
      />
      {error && <span className="max-w-40 text-xs leading-tight text-destructive">{error}</span>}
    </div>
  );
}
