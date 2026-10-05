import { useEffect, useRef, useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { clearLogs, LEVELS, levelOf, useLogs, type LogLine } from "@/core/logs";
import { tunLogTail } from "@/core/singbox";
import { useStore } from "@/core/store";

const COLORS: Record<string, string> = {
  error: "text-destructive",
  warn: "text-yellow-600",
  debug: "text-muted-foreground",
  trace: "text-muted-foreground",
};

export function LogsPage() {
  const { core, settings, updateSettings } = useStore();
  const buffered = useLogs((s) => s.lines);
  const [tunLines, setTunLines] = useState<LogLine[]>([]);
  const [query, setQuery] = useState("");
  const [minLevel, setMinLevel] = useState<string>("trace");
  const [follow, setFollow] = useState(true);
  const bottom = useRef<HTMLDivElement>(null);

  // The root TUN instance isn't our child, so its output goes to tun.log; poll it while this page is open.
  useEffect(() => {
    if (!core.tun) return setTunLines([]);
    const read = () =>
      tunLogTail(1000).then((t) =>
        setTunLines(t ? t.split("\n").map((text, id) => ({ id: -1 - id, source: "sing-box", level: levelOf(text), text })) : []),
      );
    read();
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, [core.tun]);

  const q = query.toLowerCase();
  const min = LEVELS.indexOf(minLevel as (typeof LEVELS)[number]);
  // In TUN mode sing-box lines come from tun.log; app events always come from the buffer.
  const lines = (core.tun ? [...buffered.filter((l) => l.source === "app"), ...tunLines] : buffered).filter(
    (l) => LEVELS.indexOf(l.level as (typeof LEVELS)[number]) >= min && l.text.toLowerCase().includes(q),
  );

  useEffect(() => {
    if (follow) bottom.current?.scrollIntoView({ block: "end" });
  }, [lines.length, follow]);

  return (
    <div className="flex h-[calc(100vh-7rem)] flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Input className="h-8 w-60" placeholder="Filter…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select
          className="h-8 rounded-md border bg-background px-2"
          value={minLevel}
          onChange={(e) => setMinLevel(e.target.value)}
          aria-label="Minimum level"
        >
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {l}+
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
        </label>
        <span className="ml-auto text-xs text-muted-foreground">
          sing-box level:{" "}
          <select
            className="h-7 rounded-md border bg-background px-1"
            value={settings.logLevel}
            onChange={(e) => updateSettings({ logLevel: e.target.value as typeof settings.logLevel })}
            aria-label="sing-box log level"
          >
            {LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </span>
        <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(lines.map((l) => l.text).join("\n"))}>
          <Copy /> Copy
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={clearLogs}
          disabled={!!core.tun}
          title={core.tun ? "TUN logs come from tun.log" : undefined}
        >
          <Trash2 /> Clear
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-xs">
        {lines.length === 0 ? (
          <p className="text-muted-foreground">
            No log lines
            {settings.logLevel === "warn" || settings.logLevel === "error"
              ? `; sing-box only logs ${settings.logLevel} and above right now`
              : ""}
            .
          </p>
        ) : (
          lines.map((l) => (
            <div key={l.id} className={cn("break-all whitespace-pre-wrap", COLORS[l.level])}>
              {l.source === "app" && <span className="mr-1 rounded bg-primary/10 px-1 text-primary">app</span>}
              {l.text}
            </div>
          ))
        )}
        <div ref={bottom} />
      </div>
    </div>
  );
}
