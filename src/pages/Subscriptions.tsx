import { useState, type FormEvent } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fmtUsage } from "@/lib/format";
import type { Subscription } from "@/core/store";
import { useStore } from "@/core/store";

export function SubscriptionsPage() {
  const { subscriptions, servers, refreshing, addSubscription, refreshSubscription, updateSubscription, removeSubscription } = useStore();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [hours, setHours] = useState(12);
  const [formError, setFormError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    try {
      const u = new URL(url.trim());
      if (!/^https?:$/.test(u.protocol)) throw new Error("URL must be http(s)");
      setUrl("");
      setName("");
      setFormError("");
      await addSubscription(u.href, name.trim(), hours);
    } catch (err) {
      setFormError(String(err));
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onAdd} className="space-y-2 rounded-md border p-3">
        <div className="flex gap-2">
          <Input required placeholder="Subscription URL" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Input className="w-48" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span>Auto-refresh every</span>
          <Input type="number" min={0} className="w-20" value={hours} onChange={(e) => setHours(Number(e.target.value))} />
          <span className="text-muted-foreground">hours (0 = manual)</span>
          <Button type="submit" className="ml-auto">
            <Plus /> Add
          </Button>
        </div>
        {formError && <p className="text-sm text-destructive">{formError}</p>}
      </form>

      {subscriptions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No subscriptions yet.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {subscriptions.map((s) => {
            const busy = refreshing.includes(s.id);
            const count = servers.filter((x) => x.subscriptionId === s.id).length;
            return (
              <li key={s.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <Input
                    className="h-7 border-transparent px-1 font-medium shadow-none hover:border-input"
                    value={s.name}
                    aria-label="Subscription name"
                    onChange={(e) => updateSubscription(s.id, { name: e.target.value })}
                  />
                  <p className="truncate px-1 font-mono text-xs text-muted-foreground">{s.url}</p>
                  <p className="px-1 text-xs text-muted-foreground">
                    {count} server(s) · {s.lastUpdated ? `updated ${new Date(s.lastUpdated).toLocaleString()}` : "never updated"}
                  </p>
                  {s.usage && <UsageBar usage={s.usage} />}
                  {s.lastError && <p className="px-1 text-xs break-all text-destructive">{s.lastError}</p>}
                </div>
                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                  every
                  <Input
                    type="number"
                    min={0}
                    className="h-7 w-16"
                    value={s.autoRefreshHours}
                    onChange={(e) => updateSubscription(s.id, { autoRefreshHours: Number(e.target.value) })}
                  />
                  h
                </label>
                <Button size="icon" variant="ghost" disabled={busy} aria-label="Refresh" onClick={() => refreshSubscription(s.id)}>
                  <RefreshCw className={cn(busy && "animate-spin")} />
                </Button>
                {/* window.confirm is unreliable in Tauri webviews: click twice instead. */}
                <Button
                  size={confirmDelete === s.id ? "sm" : "icon"}
                  variant={confirmDelete === s.id ? "destructive" : "ghost"}
                  aria-label="Delete subscription"
                  onBlur={() => setConfirmDelete(null)}
                  onClick={() => (confirmDelete === s.id ? removeSubscription(s.id) : setConfirmDelete(s.id))}
                >
                  {confirmDelete === s.id ? `Delete ${count} server(s)?` : <Trash2 />}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function UsageBar({ usage }: { usage: NonNullable<Subscription["usage"]> }) {
  const pct = usage.total ? Math.min(100, (usage.used / usage.total) * 100) : 0;
  return (
    <div className="space-y-0.5 px-1">
      <p className="text-xs">{fmtUsage(usage)}</p>
      {usage.total > 0 && (
        <div className="h-1 w-48 overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full", pct > 90 ? "bg-destructive" : "bg-primary")} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
