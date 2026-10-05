import { useEffect, useState } from "react";
import { AppWindow, Terminal } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { listApps, listProcesses, type PickItem } from "@/core/apps";
import type { Condition } from "@/core/store";

// Module-level cache: listing apps spawns osascript/reads many files, no need to redo it per open.
let appsCache: Promise<PickItem[]> | null = null;

export function AppPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (c: Condition) => void }) {
  const [apps, setApps] = useState<PickItem[]>([]);
  const [procs, setProcs] = useState<PickItem[]>([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    setQuery("");
    (appsCache ??= listApps()).then(setApps, (e) => {
      appsCache = null;
      setError(String(e));
    });
    listProcesses().then(setProcs, (e) => setError(String(e))); // always fresh
  }, [open]);

  const q = query.toLowerCase();
  const match = (i: PickItem) => `${i.label} ${i.detail}`.toLowerCase().includes(q);
  const appKeys = new Set(apps.map((a) => a.key));
  const sections: [string, PickItem[]][] = [
    ["Installed apps", apps.filter(match)],
    ["Running processes", procs.filter((p) => !appKeys.has(p.key) && match(p))],
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pick an app</DialogTitle>
        </DialogHeader>
        <Input autoFocus placeholder="Search apps and processes…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="-mx-2 min-h-0 flex-1 overflow-auto">
          {sections.map(([title, items]) => (
            <section key={title} className="mb-2">
              <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">
                {title} · {items.length}
              </h3>
              {items.map((i) => (
                <button
                  key={i.key}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-accent"
                  onClick={() => {
                    onPick(i.condition);
                    onClose();
                  }}
                >
                  {i.icon ? (
                    <img src={i.icon} alt="" className="size-6" />
                  ) : title === "Installed apps" ? (
                    <AppWindow className="size-6 p-0.5 text-muted-foreground" />
                  ) : (
                    <Terminal className="size-6 p-0.5 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{i.label}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">{i.detail}</span>
                  </span>
                </button>
              ))}
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
