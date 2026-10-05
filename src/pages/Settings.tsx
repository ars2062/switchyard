import { useEffect } from "react";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { Switch } from "@/components/ui/switch";
import { useStore, type Settings } from "@/core/store";

export function SettingsPage() {
  const { settings, servers, core, updateSettings } = useStore();
  // The OS login item is the truth (the user may remove it in System Settings); keep our copy in sync.
  useEffect(() => {
    isEnabled().then((autostart) => autostart !== settings.autostart && updateSettings({ autostart }), console.error);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function setAutostart(on: boolean) {
    await (on ? enable() : disable());
    updateSettings({ autostart: await isEnabled() });
  }

  const tunServerMissing = settings.tunServerId !== undefined && !servers.some((s) => s.id === settings.tunServerId);
  const status = core.tunStarting
    ? "Waiting for your admin password…"
    : core.tun && core.running
      ? "Active: system traffic is going through Switchyard."
      : settings.tunEnabled
        ? "Starting…"
        : "Off";

  return (
    <div className="max-w-2xl space-y-6">
      <section className="space-y-3 rounded-md border p-4">
        <div className="flex items-center gap-3">
          <Switch
            checked={settings.tunEnabled}
            onCheckedChange={(tunEnabled) => updateSettings({ tunEnabled })}
            disabled={core.tunStarting}
            aria-label="TUN mode"
          />
          <div>
            <h2 className="font-medium">TUN mode</h2>
            <p className="text-xs text-muted-foreground">
              Routes all apps, including ones without proxy settings. Asks for your admin password once each time it starts, because only
              TUN mode runs sing-box as root.
            </p>
          </div>
        </div>
        <p className="text-sm" role="status">
          Status: <span className={core.tun && core.running ? "text-green-600" : ""}>{status}</span>
        </p>
        <label className="flex items-center gap-2 text-sm">
          Traffic no rule matches goes to
          <select
            className="h-8 flex-1 rounded-md border bg-background px-2"
            value={tunServerMissing ? "" : (settings.tunServerId ?? "direct")}
            onChange={(e) => updateSettings({ tunServerId: e.target.value === "direct" ? undefined : e.target.value })}
          >
            {tunServerMissing && <option value="">⚠ server removed: using Direct</option>}
            <option value="direct">Direct (only rules send traffic to servers)</option>
            <optgroup label="Server">
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <p className="text-xs text-muted-foreground">
          Rules with the TUN chip on the Rules page apply first. Local network addresses (192.168.x.x, 10.x.x.x…) always bypass TUN. With a
          server selected, DNS is resolved over HTTPS through it.
        </p>
      </section>

      <section className="space-y-3 rounded-md border p-4">
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={settings.autostart} onCheckedChange={(on) => setAutostart(on).catch(console.error)} />
          <span>
            Launch at login
            <span className="block text-xs text-muted-foreground">Starts hidden in the tray with your proxies running.</span>
          </span>
        </label>
        <label className="flex items-center gap-2 text-sm">
          sing-box log level
          <select
            className="h-8 rounded-md border bg-background px-2"
            value={settings.logLevel}
            onChange={(e) => updateSettings({ logLevel: e.target.value as Settings["logLevel"] })}
          >
            {["trace", "debug", "info", "warn", "error"].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
      </section>
    </div>
  );
}
