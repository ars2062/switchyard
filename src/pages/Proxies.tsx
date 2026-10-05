import { useState } from "react";
import { Check, Copy, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useStore } from "@/core/store";

export function ProxiesPage() {
  const { proxies, servers, updateProxy, removeProxy } = useStore();
  const [copied, setCopied] = useState<string | null>(null);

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
            <Button variant="outline" size="sm" className="font-mono" onClick={() => copy(p.id, p.port)} title="Copy address">
              127.0.0.1:{p.port} {copied === p.id ? <Check /> : <Copy />}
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
            <Button size="icon" variant="ghost" aria-label="Delete proxy" onClick={() => removeProxy(p.id)}>
              <Trash2 />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
