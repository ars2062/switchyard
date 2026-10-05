import { useState, type FormEvent } from "react";
import { AppWindow, GripVertical, Plus, Trash2, X } from "lucide-react";
import { AppPicker } from "@/components/AppPicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useStore, type Condition, type Rule } from "@/core/store";

const ADS_URL = "https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-category-ads-all.srs";
const PRIVATE_CIDRS = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "100.64.0.0/10",
  "fc00::/7",
  "fe80::/10",
  "::1/128",
];

const PRESETS: Omit<Rule, "id">[] = [
  {
    name: "Private IPs → Direct",
    enabled: true,
    conditions: PRIVATE_CIDRS.map((value) => ({ kind: "ip_cidr", value })),
    target: { type: "direct" },
  },
  { name: "Block ads", enabled: true, conditions: [{ kind: "rule_set", value: ADS_URL }], target: { type: "block" } },
];

// Kinds typed by hand. Apps (process_name/process_path) only come from the picker.
const TYPED: { kind: Condition["kind"]; label: string; placeholder: string; valid: (v: string) => boolean }[] = [
  { kind: "domain_suffix", label: "Domain suffix", placeholder: "example.com", valid: (v) => /^[a-z0-9.-]+$/.test(v) },
  { kind: "domain", label: "Exact domain", placeholder: "www.example.com", valid: (v) => /^[a-z0-9.-]+$/.test(v) },
  { kind: "domain_keyword", label: "Keyword", placeholder: "google", valid: (v) => !/\s/.test(v) },
  { kind: "ip_cidr", label: "IP / CIDR", placeholder: "1.2.3.0/24", valid: (v) => /^[0-9a-f:.]+(\/\d{1,3})?$/.test(v) },
  { kind: "rule_set", label: "Rule-set URL", placeholder: "https://…/list.srs", valid: (v) => /^https?:\/\/\S+$/.test(v) },
];

function chipLabel({ kind, value }: Condition) {
  if (kind === "process_path") return value.endsWith(".app") ? value.slice(value.lastIndexOf("/") + 1, -4) : value;
  if (kind === "rule_set") return value === ADS_URL ? "Ads list" : value.slice(value.lastIndexOf("/") + 1);
  return value;
}
const kindLabel = (k: Condition["kind"]) => (k.startsWith("process_") ? "app" : (TYPED.find((t) => t.kind === k)?.label ?? k));

export function RulesPage() {
  const { rules, ruleSetErrors, addRule, moveRule } = useStore();
  const [armed, setArmed] = useState<string | null>(null); // drag only starts from the grip
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => addRule({ name: "New rule", enabled: true, conditions: [], target: { type: "direct" } })}>
          <Plus /> New rule
        </Button>
        <span className="ml-2 text-xs text-muted-foreground">Presets:</span>
        {PRESETS.map((p) => (
          <Button key={p.name} variant="outline" size="sm" onClick={() => addRule(p)}>
            {p.name}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Checked top to bottom, first match wins; drag to reorder. A rule matches when any of its domain/IP/list conditions match
        <b> and</b> any of its apps match. Unmatched traffic goes to the proxy's own server (for TUN: the server chosen in Settings).
      </p>
      {ruleSetErrors.map((e) => (
        <p key={e} className="text-xs break-all text-destructive">
          Rule-set download failed, rules using it are paused: {e}
        </p>
      ))}

      {rules.length === 0 ? (
        <p className="text-sm text-muted-foreground">No rules yet. Start from a preset or create one.</p>
      ) : (
        <ul className="space-y-2">
          {rules.map((r, i) => (
            <li
              key={r.id}
              draggable={armed === r.id}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                setDrag({ from: i, over: i });
              }}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                if (drag.over !== i) setDrag({ ...drag, over: i });
              }}
              onDrop={() => drag && drag.from !== i && moveRule(drag.from, i)}
              onDragEnd={() => {
                setDrag(null);
                setArmed(null);
              }}
              className={cn(
                "rounded-md border",
                drag?.from === i && "opacity-50",
                drag &&
                  drag.over === i &&
                  drag.from !== i &&
                  (drag.from < i ? "border-b-primary border-b-2" : "border-t-primary border-t-2"),
              )}
            >
              <RuleCard rule={r} onGrip={() => setArmed(r.id)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RuleCard({ rule, onGrip }: { rule: Rule; onGrip: () => void }) {
  const { servers, proxies, settings, updateRule, removeRule, toggleRuleProxy, toggleRuleTun } = useStore();
  const [kind, setKind] = useState<Condition["kind"]>("domain_suffix");
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [picking, setPicking] = useState(false);
  const typed = TYPED.find((t) => t.kind === kind)!;

  const addCondition = (c: Condition) => {
    if (!rule.conditions.some((x) => x.kind === c.kind && x.value === c.value))
      updateRule(rule.id, { conditions: [...rule.conditions, c] });
  };

  function onAdd(e: FormEvent) {
    e.preventDefault();
    const v = kind === "rule_set" ? value.trim() : value.trim().toLowerCase();
    if (!typed.valid(v)) return setInvalid(true);
    addCondition({ kind, value: v });
    setValue("");
  }

  const t = rule.target;
  const targetValue = t.type === "server" ? `server:${t.serverId}` : t.type;
  const serverMissing = t.type === "server" && !servers.some((s) => s.id === t.serverId);

  return (
    <div className={cn("space-y-2 p-3", !rule.enabled && "opacity-60")}>
      <div className="flex items-center gap-2">
        <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" onMouseDown={onGrip} aria-label="Drag to reorder" />
        <Switch checked={rule.enabled} onCheckedChange={(enabled) => updateRule(rule.id, { enabled })} aria-label="Enabled" />
        <Input
          className="h-8 flex-1 border-transparent px-1 font-medium shadow-none hover:border-input"
          value={rule.name}
          aria-label="Rule name"
          onChange={(e) => updateRule(rule.id, { name: e.target.value })}
        />
        <span className="text-muted-foreground">→</span>
        <select
          className={cn("h-8 max-w-56 rounded-md border bg-background px-2 text-sm", serverMissing && "border-destructive")}
          value={serverMissing ? "" : targetValue}
          aria-label="Target"
          onChange={(e) => {
            const v = e.target.value;
            updateRule(rule.id, {
              target: v.startsWith("server:") ? { type: "server", serverId: v.slice(7) } : { type: v as "direct" | "block" },
            });
          }}
        >
          {serverMissing && <option value="">⚠ server removed</option>}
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
        <Button size="icon" variant="ghost" aria-label="Delete rule" onClick={() => removeRule(rule.id)}>
          <Trash2 />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pl-6">
        {rule.conditions.length === 0 && <span className="text-xs text-muted-foreground">No conditions yet; the rule is inactive.</span>}
        {rule.conditions.map((c) => (
          <Badge key={`${c.kind}:${c.value}`} variant="secondary" className="gap-1 pr-1 font-normal" title={c.value}>
            <span className="text-muted-foreground">{kindLabel(c.kind)}</span>
            <span className="max-w-60 truncate">{chipLabel(c)}</span>
            <button
              aria-label="Remove condition"
              className="rounded-sm hover:bg-background"
              onClick={() => updateRule(rule.id, { conditions: rule.conditions.filter((x) => x !== c) })}
            >
              <X className="size-3" />
            </button>
          </Badge>
        ))}
      </div>

      <form onSubmit={onAdd} className="flex items-center gap-2 pl-6">
        <select
          className="h-8 rounded-md border bg-background px-2 text-sm"
          value={kind}
          aria-label="Condition type"
          onChange={(e) => setKind(e.target.value as Condition["kind"])}
        >
          {TYPED.map((t) => (
            <option key={t.kind} value={t.kind}>
              {t.label}
            </option>
          ))}
        </select>
        <Input
          className={cn("h-8 flex-1", invalid && "border-destructive")}
          placeholder={typed.placeholder}
          value={value}
          aria-invalid={invalid}
          onChange={(e) => {
            setValue(e.target.value);
            setInvalid(false);
          }}
        />
        <Button type="submit" size="sm" variant="outline" disabled={!value.trim()}>
          Add
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setPicking(true)}>
          <AppWindow /> App…
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-1.5 pl-6 text-xs">
        <span className="text-muted-foreground">Applies to:</span>
        {proxies.map((p) => (
          <Chip key={p.id} on={p.ruleSetIds.includes(rule.id)} onClick={() => toggleRuleProxy(rule.id, p.id)}>
            {p.name}
          </Chip>
        ))}
        <Chip on={settings.tunRuleIds.includes(rule.id)} onClick={() => toggleRuleTun(rule.id)}>
          TUN
        </Chip>
      </div>

      <AppPicker open={picking} onClose={() => setPicking(false)} onPick={addCondition} />
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-full border px-2 py-0.5",
        on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}
