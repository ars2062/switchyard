import { useState } from "react";
import { Cable, Gauge, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtUsage } from "@/lib/format";
import { useStore } from "@/core/store";
import { DEFAULT_FILTER, filterServers, type ServerFilter } from "@/core/filter";
import { PROTOCOLS } from "@/core/links";

export function ServersPage() {
  const { servers, subscriptions, testing, core, importLinks, removeServer, testLatency, createProxy } = useStore();
  const [created, setCreated] = useState<string | null>(null);
  const [filter, setFilterState] = useState<ServerFilter>(loadFilter);
  const setFilter = (patch: Partial<ServerFilter>) => {
    const next = { ...filter, ...patch };
    setFilterState(next);
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: filter just isn't remembered */
    }
  };
  const filtered = JSON.stringify({ ...filter, query: "" }) !== JSON.stringify({ ...DEFAULT_FILTER, query: "" });
  const [paste, setPaste] = useState<string | null>(null);
  const [result, setResult] = useState<ReturnType<typeof importLinks> | null>(null);

  const shown = filterServers(servers, filter);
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
        <Input placeholder="Search servers…" value={filter.query} onChange={(e) => setFilter({ query: e.target.value })} />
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

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <FilterSelect label="Group" value={filter.group} onChange={(group) => setFilter({ group })}>
          <option value="all">All groups</option>
          <option value="manual">Manual</option>
          {subscriptions.map((sub) => (
            <option key={sub.id} value={sub.id}>
              {sub.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          label="Protocol"
          value={filter.protocol}
          onChange={(protocol) => setFilter({ protocol: protocol as ServerFilter["protocol"] })}
        >
          <option value="all">All protocols</option>
          {PROTOCOLS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect label="Status" value={filter.status} onChange={(status) => setFilter({ status: status as ServerFilter["status"] })}>
          <option value="all">Any status</option>
          <option value="ok">Reachable</option>
          <option value="untested">Untested</option>
          <option value="timeout">Timed out</option>
        </FilterSelect>
        <FilterSelect label="Sort" value={filter.sort} onChange={(sort) => setFilter({ sort: sort as ServerFilter["sort"] })}>
          <option value="default">Original order</option>
          <option value="latency">Fastest first</option>
          <option value="name">Name</option>
        </FilterSelect>
        {(filtered || filter.query) && (
          <>
            <span className="text-muted-foreground">
              {shown.length} of {servers.length}
            </span>
            <Button size="sm" variant="ghost" className="h-7" onClick={() => setFilter(DEFAULT_FILTER)}>
              Reset
            </Button>
          </>
        )}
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

const FILTER_KEY = "servers-filter";

function loadFilter(): ServerFilter {
  try {
    return { ...DEFAULT_FILTER, ...JSON.parse(localStorage.getItem(FILTER_KEY) ?? "{}"), query: "" };
  } catch {
    return DEFAULT_FILTER;
  }
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <select
      aria-label={label}
      className={cn("h-7 rounded-md border bg-background px-2", value !== "all" && value !== "default" && "border-primary")}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {children}
    </select>
  );
}
