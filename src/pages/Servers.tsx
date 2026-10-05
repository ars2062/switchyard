import { useState } from "react";
import { Cable, Gauge, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtUsage } from "@/lib/format";
import { useStore } from "@/core/store";

export function ServersPage() {
  const { servers, subscriptions, testing, core, importLinks, removeServer, testLatency, createProxy } = useStore();
  const [created, setCreated] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [paste, setPaste] = useState<string | null>(null);
  const [result, setResult] = useState<ReturnType<typeof importLinks> | null>(null);

  const q = query.toLowerCase();
  const shown = servers.filter((s) => `${s.name} ${s.protocol} ${s.outbound.server}`.toLowerCase().includes(q));
  const groups = [{ id: undefined as string | undefined, name: "Manual" }, ...subscriptions]
    .map((g) => ({ ...g, items: shown.filter((s) => s.subscriptionId === g.id) }))
    .filter((g) => g.items.length);

  async function onCreateProxy(id: string) {
    await createProxy(id);
    setCreated(id);
    setTimeout(() => setCreated((c) => (c === id ? null : c)), 1500);
  }

  function onImport() {
    const r = importLinks(paste ?? "");
    setResult(r);
    if (!r.errors.length) setPaste(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Input placeholder="Search servers…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button
          variant="outline"
          disabled={!core.running || !shown.length}
          title={core.running ? "Test latency of the servers shown" : "sing-box is not running"}
          onClick={() => testLatency(shown.map((s) => s.id))}
        >
          <Gauge /> Test
        </Button>
        <Button onClick={() => setPaste(paste === null ? "" : null)}>
          <Plus /> Import links
        </Button>
      </div>

      {paste !== null && (
        <div className="space-y-2 rounded-md border p-3">
          <Textarea
            autoFocus
            rows={6}
            className="font-mono text-xs"
            placeholder="Paste vless:// vmess:// trojan:// ss:// hy2:// links, one per line (or a base64 blob)"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPaste(null)}>
              Cancel
            </Button>
            <Button onClick={onImport} disabled={!paste.trim()}>
              Import
            </Button>
          </div>
        </div>
      )}

      {result && (
        <div className="space-y-1 text-sm">
          <p>
            Added {result.added}
            {result.skipped ? `, skipped ${result.skipped} duplicate(s)` : ""}
            {result.errors.length ? `, ${result.errors.length} failed:` : "."}
          </p>
          {result.errors.map((e) => (
            <p key={e} className="font-mono text-xs break-all text-destructive">
              {e}
            </p>
          ))}
        </div>
      )}

      {servers.length === 0 ? (
        <p className="text-sm text-muted-foreground">No servers yet. Import some share links to get started.</p>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.id ?? "manual"}>
              <h2 className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {g.name} · {g.items.length}
                {"usage" in g && g.usage && <span className="ml-2 normal-case">{fmtUsage(g.usage)}</span>}
              </h2>
              <ul className="divide-y rounded-md border">
                {g.items.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-3 py-1.5">
                    <span className="flex-1 truncate text-sm">{s.name}</span>
                    <Badge variant="secondary">{s.protocol}</Badge>
                    <span className="w-48 truncate text-right font-mono text-xs text-muted-foreground">
                      {String(s.outbound.server)}:{String(s.outbound.server_port)}
                    </span>
                    <Latency ms={s.latency} busy={testing.includes(s.id)} />
                    <Button size="sm" variant="ghost" onClick={() => onCreateProxy(s.id)} title="Create a local proxy using this server">
                      <Cable /> {created === s.id ? "Created" : "Proxy"}
                    </Button>
                    <Button size="icon" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => removeServer(s.id)}>
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {shown.length === 0 && <p className="text-sm text-muted-foreground">No matches.</p>}
        </div>
      )}
    </div>
  );
}

function Latency({ ms, busy }: { ms?: number; busy: boolean }) {
  const text = busy ? "…" : ms === undefined ? "" : ms < 0 ? "timeout" : `${ms} ms`;
  const color =
    ms === undefined || busy
      ? ""
      : ms < 0
        ? "text-destructive"
        : ms < 300
          ? "text-green-600"
          : ms < 800
            ? "text-yellow-600"
            : "text-orange-600";
  return <span className={cn("w-16 text-right font-mono text-xs tabular-nums", color)}>{text}</span>;
}
