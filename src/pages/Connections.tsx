import { useState } from "react";
import { ArrowDown, ArrowUp, ListPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { fmtBytes, fmtSpeed } from "@/lib/format";
import { conditionForPath } from "@/core/apps";
import { closeConnection, useLive, type Conn } from "@/core/live";
import { useStore, type Condition, type Rule } from "@/core/store";

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** Tag -> display name for our proxies (p:), servers (s:) and rule-sets (rs:). */
function useNames() {
  const { proxies, servers } = useStore();
  const names = new Map<string, string>([
    ...proxies.map((p) => [`p:${p.id}`, p.name] as const),
    ...servers.map((s) => [`s:${s.id}`, s.name] as const),
  ]);
  const name = (tag: string) => names.get(tag) ?? (tag.startsWith("rs:") ? basename(tag) : tag);
  // sing-box rule strings look like "inbound=p:… domain_suffix=x.com => route(s:…)"; the inbound is the Proxy column.
  const rule = (r: string) => {
    const s = r.replace(/^inbound=\S+\s*/, "").replace(/\b(?:rs|p|s):[^\s)\]]+/g, name);
    return s.startsWith("=>") ? "default" : s;
  };
  return { name, rule };
}

export function ConnectionsPage() {
  const { conns, total } = useLive();
  const running = useStore((s) => s.core.running);
  const { name, rule } = useNames();
  const [query, setQuery] = useState("");
  const [ruleFor, setRuleFor] = useState<Conn | null>(null);

  const q = query.toLowerCase();
  const shown = conns.filter((c) => `${c.host} ${c.process ?? ""} ${name(c.inbound)} ${name(c.outbound)}`.toLowerCase().includes(q));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Input placeholder="Filter by host, app, proxy or server…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums">
          <ArrowUp className="size-3" /> {fmtSpeed(total.up)} <ArrowDown className="ml-2 size-3" /> {fmtSpeed(total.down)}
        </span>
      </div>

      {!running ? (
        <p className="text-sm text-muted-foreground">
          sing-box isn't running, so there's nothing to show. See the error above or the Logs page.
        </p>
      ) : conns.length === 0 ? (
        <p className="text-sm text-muted-foreground">No active connections. Traffic through your proxies (or TUN) shows up here live.</p>
      ) : (
        <table className="w-full table-fixed text-left text-xs">
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th className="w-[24%] py-1 font-medium">Host</th>
              <th className="w-[14%] font-medium">App</th>
              <th className="w-[12%] font-medium">Proxy</th>
              <th className="w-[22%] font-medium">Rule</th>
              <th className="w-[12%] font-medium">Outbound</th>
              <th className="w-[10%] text-right font-medium">↓ / ↑</th>
              <th className="w-16" />
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.id} className="border-b last:border-0 hover:bg-accent/50">
                <td className="truncate py-1 font-mono" title={`${c.network} ${c.host}:${c.port}`}>
                  {c.host}:{c.port}
                </td>
                <td className="truncate" title={c.process}>
                  {c.process ? basename(c.process) : "—"}
                </td>
                <td className="truncate">{name(c.inbound)}</td>
                <td className="truncate font-mono" title={rule(c.rule)}>
                  {rule(c.rule)}
                </td>
                <td className="truncate">{name(c.outbound)}</td>
                <td className="text-right font-mono tabular-nums">
                  {fmtBytes(c.download)} / {fmtBytes(c.upload)}
                </td>
                <td className="text-right whitespace-nowrap">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-6"
                    title="Create rule from this connection"
                    onClick={() => setRuleFor(c)}
                  >
                    <ListPlus />
                  </Button>
                  <Button size="icon" variant="ghost" className="size-6" title="Close connection" onClick={() => closeConnection(c.id)}>
                    <X />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ruleFor && <RuleFromConnection conn={ruleFor} onClose={() => setRuleFor(null)} />}
    </div>
  );
}

function RuleFromConnection({ conn, onClose }: { conn: Conn; onClose: () => void }) {
  const { servers, addRule } = useStore();
  const isIp = /^[\d.]+$|:/.test(conn.host);
  const hostCond: Condition = isIp ? { kind: "ip_cidr", value: conn.host } : { kind: "domain_suffix", value: conn.host };
  const appCond = conn.process ? conditionForPath(conn.process) : null;
  const [useHost, setUseHost] = useState(true);
  const [useApp, setUseApp] = useState(false);
  const [target, setTarget] = useState("direct");

  function create() {
    const conditions = [useHost && hostCond, useApp && appCond].filter((c): c is Condition => !!c);
    const t: Rule["target"] = target.startsWith("server:")
      ? { type: "server", serverId: target.slice(7) }
      : { type: target as "direct" | "block" };
    addRule({ name: useHost ? conn.host : basename(appCond?.value ?? "rule"), enabled: true, conditions, target: t });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create rule</DialogTitle>
        </DialogHeader>
        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={useHost} onChange={(e) => setUseHost(e.target.checked)} />
            {isIp ? "IP" : "Domain and subdomains"}: <code className="text-xs">{hostCond.value}</code>
          </label>
          {appCond && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={useApp} onChange={(e) => setUseApp(e.target.checked)} />
              App: <code className="truncate text-xs">{basename(appCond.value)}</code>
            </label>
          )}
          <label className="flex items-center gap-2">
            Send to
            <select className="h-8 flex-1 rounded-md border bg-background px-2" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="direct">Direct</option>
              <option value="block">Block</option>
              <optgroup label="Server">
                {servers.map((s) => (
                  <option key={s.id} value={`server:${s.id}`}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <p className="text-xs text-muted-foreground">
            Added at the end of your rules and applied to all proxies; adjust it on the Rules page.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={create} disabled={!useHost && !useApp}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
