# Switchyard

A personal v2ray-style proxy client for macOS and Linux, built on Tauri v2 + React and a bundled [sing-box](https://sing-box.sagernet.org/).

- Import vless (Reality, ws, grpc…), vmess, trojan, ss and hysteria2 share links, or whole subscriptions (with usage and expiry)
- One click turns any server into a local SOCKS+HTTP proxy on its own port
- Visual routing rules by domain, IP, remote rule-set or app (picked from installed apps or running processes)
- Live connections, per-proxy speeds, latency tests, tray menu
- Optional TUN mode to route every app; only this mode runs sing-box as root, with one password prompt per session

## Develop

Requires Node 22+, pnpm and Rust (stable).

```sh
pnpm install
pnpm fetch:singbox   # downloads the pinned sing-box into src-tauri/binaries (add --all for every platform)
pnpm tauri dev
pnpm test            # Vitest: link parsing, config generator (validated with `sing-box check`), merge, filters
```

## Build

```sh
pnpm tauri build --bundles app,dmg        # macOS
pnpm tauri build --bundles appimage,deb   # Linux (needs libwebkit2gtk-4.1-dev, libayatana-appindicator3-dev, librsvg2-dev)
```

Output lands in `src-tauri/target/release/bundle/`. The `build` GitHub workflow builds all four targets (macOS arm64/x64, Linux x64/arm64) when run manually or on a `v*` tag.

Builds are unsigned: on macOS, right-click the app and choose Open the first time.

## How it works

- State (servers, subscriptions, proxies, rules, settings) lives in `state.json` in the app data dir.
- `src/core/config.ts` turns that state into a sing-box config (pure, tested). Every change is checked with `sing-box check` before it's applied; a rejected config leaves the running one alone.
- Runtime data (connections, speeds, latency) comes from sing-box's Clash API on 127.0.0.1 with a per-session random secret.
- TUN mode: `src-tauri/src/tun.sh` (compiled into the binary) runs as root via osascript / pkexec, runs sing-box, and hot-reloads it on config changes, so editing rules never prompts again. It stops when TUN is turned off or the app exits.

## Known limits

- TUN on Linux works best from the .deb: an AppImage's files live on a FUSE mount that root usually can't read.
- Downloaded rule-sets aren't refreshed automatically yet (delete them from the app data `rulesets/` folder to refetch).
- Linux desktops without a tray (stock GNOME) can't show the tray icon; launch Switchyard again to bring back a hidden window.
