import { defaultWindowIcon } from "@tauri-apps/api/app";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { TrayIcon } from "@tauri-apps/api/tray";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useStore, type Server } from "./store";
import trayIconUrl from "../../src-tauri/icons/tray.png";

let started = false;

export async function startTray() {
  if (started) return;
  started = true;
  const win = getCurrentWindow();
  // macOS: monochrome template icon that adapts to light/dark menu bars. Linux panels vary, so use the app icon.
  const isMac = navigator.userAgent.includes("Mac");
  const tray = await TrayIcon.new({
    id: "main",
    icon: isMac ? new Uint8Array(await (await fetch(trayIconUrl)).arrayBuffer()) : ((await defaultWindowIcon()) ?? undefined),
    iconAsTemplate: isMac,
    tooltip: "Switchyard",
    showMenuOnLeftClick: true,
  });
  // Only hide-on-close once the tray exists, so the window can never become unreachable.
  // ponytail: on Linux desktops without a tray (stock GNOME) the icon is invisible; add a "close to tray" setting if that bites.
  await win.onCloseRequested((e) => {
    e.preventDefault();
    win.hide();
  });

  let menu: Menu | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rebuild = async () => {
    const old = menu;
    menu = await buildMenu();
    await tray.setMenu(menu);
    await old?.close(); // menus are native resources; free the previous one
  };
  await rebuild();
  useStore.subscribe((s, p) => {
    if (s.proxies === p.proxies && s.servers === p.servers && s.settings.tunEnabled === p.settings.tunEnabled) return;
    clearTimeout(timer);
    timer = setTimeout(rebuild, 300);
  });
}

/** Current server first, then by latency (fastest, untested, timed out). */
function serverChoices(servers: Server[], currentId: string) {
  const rank = (s: Server) => (s.id === currentId ? -2 : s.latency === undefined ? 1e6 : s.latency < 0 ? 1e7 : s.latency);
  // ponytail: capped at 25 so the native menu stays usable; the Proxies page lists all servers.
  return [...servers].sort((a, b) => rank(a) - rank(b)).slice(0, 25);
}

async function buildMenu() {
  const win = getCurrentWindow();
  const { proxies, servers, settings, updateProxy, updateSettings } = useStore.getState();
  const separator = () => PredefinedMenuItem.new({ item: "Separator" });

  const proxyMenus = await Promise.all(
    proxies.map(async (p) =>
      Submenu.new({
        text: `${p.enabled ? "●" : "○"}  ${p.name}  :${p.port}`,
        items: [
          await CheckMenuItem.new({ text: "Enabled", checked: p.enabled, action: () => updateProxy(p.id, { enabled: !p.enabled }) }),
          await separator(),
          ...(await Promise.all(
            serverChoices(servers, p.serverId).map((s) =>
              CheckMenuItem.new({
                text: s.latency !== undefined && s.latency >= 0 ? `${s.name}   ${s.latency} ms` : s.name,
                checked: s.id === p.serverId,
                action: () => updateProxy(p.id, { serverId: s.id }),
              }),
            ),
          )),
        ],
      }),
    ),
  );

  return Menu.new({
    items: [
      await MenuItem.new({
        text: "Show / Hide Switchyard",
        action: async () => ((await win.isVisible()) ? win.hide() : (await win.show(), await win.setFocus())),
      }),
      await separator(),
      ...(proxyMenus.length ? proxyMenus : [await MenuItem.new({ text: "No proxies yet", enabled: false })]),
      await separator(),
      await CheckMenuItem.new({
        text: "TUN mode (all traffic)",
        checked: settings.tunEnabled,
        action: () => updateSettings({ tunEnabled: !useStore.getState().settings.tunEnabled }),
      }),
      await separator(),
      // Destroying the last window exits the app; the shell plugin then kills sing-box.
      await MenuItem.new({ text: "Quit", action: () => win.destroy() }),
    ],
  });
}
