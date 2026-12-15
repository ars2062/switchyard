<div align="center">

<img src="src-tauri/icons/source.png" width="112" alt="Switchyard icon" />

# Switchyard

**A fast, friendly desktop proxy client for macOS, Windows and Linux, powered by [sing-box](https://sing-box.sagernet.org/).**

Paste a share link, click once, and get a local proxy, with per-app routing rules, live traffic and an optional system-wide TUN mode.

[![build](https://github.com/ars2062/switchyard/actions/workflows/build.yml/badge.svg)](https://github.com/ars2062/switchyard/actions/workflows/build.yml)
[![release](https://img.shields.io/github/v/release/ars2062/switchyard?include_prereleases&sort=semver)](https://github.com/ars2062/switchyard/releases)
[![license](https://img.shields.io/github/license/ars2062/switchyard)](LICENSE)
![platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-blue)

</div>

<!-- Add a screenshot: save it as docs/screenshot.png and uncomment the line below.
<p align="center"><img src="docs/screenshot.png" width="820" alt="Switchyard: servers, proxies and live connections" /></p>
-->

## Features

**Servers and subscriptions**
- Import Xray JSON subscriptions as individual compatible endpoints. Provider routing, balancers, DNS and multiplexing stay app-managed; unsupported chains, VLESS encryption and gRPC modes are reported and skipped. TLS cipher choices unavailable in sing-box are omitted.
- Import `vless://` (incl. Reality, WebSocket, gRPC, HTTPUpgrade), `vmess://`, `trojan://`, `ss://` and `hysteria2://` links, one at a time or pasted in bulk
- Subscriptions with scheduled refresh, base64 or plain-text lists, and **data usage / expiry** from the provider
- Refreshes keep server identities stable, so proxies never break when a provider rotates credentials
- Latency testing, filtering by group, protocol and status, and fastest-first sorting

**Proxies**
- One click turns any server into a local **SOCKS5 + HTTP** proxy on an auto-assigned free port (editable)
- On/off toggles, copy-address button and **live up/down speed** per proxy

**Routing**
- Visual rule builder: condition chips (domain, suffix, keyword, IP/CIDR, remote rule-set, **app**) → Direct, Block or any server
- **App picker** lists installed apps with their icons and running processes. No typing process names by hand
- Drag to reorder (first match wins), presets such as *Private IPs → Direct* and *Block ads*
- Rules attach per proxy and to TUN

**Observability**
- Live connections view (host, app, matched rule, outbound) with *create rule from this connection* and close actions
- Logs view mixing sing-box output with app events
- Tray menu: show/hide, toggle proxies, switch servers, toggle TUN

**TUN mode (optional)**
- Routes every app on the system, including ones without proxy settings
- One admin prompt per session (macOS password dialog, Windows UAC, Linux polkit); rule edits hot-reload without asking again
- DNS over HTTPS through your server, LAN traffic bypassed, QUIC fallback to TCP

## Install

Grab the installer for your platform from the [latest release](https://github.com/ars2062/switchyard/releases):

| Platform | File |
|---|---|
| macOS (Apple Silicon / Intel) | `Switchyard_x.y.z_aarch64.dmg` / `Switchyard_x.y.z_x64.dmg` |
| Windows 10/11 (x64) | `Switchyard_x.y.z_x64-setup.exe` |
| Linux (x64 / arm64) | `.deb` (recommended) or `.AppImage` |

> [!NOTE]
> Builds are not code-signed yet. **macOS:** right-click the app → *Open* the first time. **Windows:** SmartScreen → *More info* → *Run anyway*.

## How it works

```mermaid
flowchart LR
    UI["React UI<br/>(Zustand store)"] -->|"state.json"| Gen["Config generator<br/>(pure TypeScript, tested)"]
    Gen -->|"config.json"| Check{"sing-box check"}
    Check -->|"valid"| Core["sing-box<br/>(unprivileged)"]
    Check -->|"valid, TUN on"| Sup["Supervisor<br/>(elevated, hot-reloads)"] --> CoreTun["sing-box<br/>(TUN)"]
    Check -->|"rejected"| UI
    Core & CoreTun -->|"Clash API + WebSocket<br/>(127.0.0.1, random secret)"| UI
```

- **One source of truth.** Everything the user does edits a single store, persisted as JSON. A **pure function** turns it into a sing-box config, so routing behaviour is unit-tested instead of hand-checked.
- **Never break a working setup.** Every new config is validated with `sing-box check` before the running instance is touched. A rejected config leaves the old one running and shows the error.
- **Least privilege.** sing-box runs as your user. Only TUN mode elevates, and it elevates the app's own binary in a fixed `--tun-supervisor` mode. The webview can't choose what runs as root/admin.
- **Resilient.** Leftover processes from a crash are cleaned up at start. A running TUN session is adopted after an app restart instead of prompting again, and remote rule-sets are downloaded (direct, then via your own proxy) and handed to sing-box as local files so an unreachable URL can't stop it starting.

## Tech stack

| Layer | Choice |
|---|---|
| Shell | [Tauri v2](https://tauri.app) (Rust kept minimal: free-port check, elevation, TUN supervisor) |
| UI | React 19, TypeScript, Vite, Tailwind v4, [shadcn/ui](https://ui.shadcn.com) |
| State and validation | Zustand, Zod |
| Engine | [sing-box](https://github.com/SagerNet/sing-box), bundled as a sidecar |
| Tests | Vitest (generated configs are validated by the real `sing-box check`), cargo test |
| CI/CD | GitHub Actions + `tauri-action`: 5 targets, draft releases from tags |

## Development

**Prerequisites:** Node 22+, pnpm, Rust (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS (Xcode CLT on macOS; WebView2 + MSVC Build Tools on Windows; `libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev` on Linux).

```sh
pnpm install
pnpm fetch:singbox   # downloads the pinned sing-box for your platform into src-tauri/binaries
pnpm tauri dev       # run the app with hot reload
pnpm test            # unit tests
```

| Command | What it does |
|---|---|
| `pnpm tauri dev` | Run the app in development |
| `pnpm test` | Vitest: link parsing, config generator, merges, filters, live stats |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust tests (macOS elevation quoting) |
| `pnpm tauri build` | Build installers for the current platform into `src-tauri/target/release/bundle/` |
| `bash scripts/fetch-singbox.sh --all` | Fetch sing-box for every platform |

<details>
<summary><b>Project structure</b></summary>

```
src/
  core/            app logic, framework-free where possible
    links.ts       share-link parsing → sing-box outbounds
    config.ts      state → sing-box config (pure)
    store.ts       Zustand store + JSON persistence
    runner.ts      keeps sing-box in sync with the store (check → swap → restart / hot reload)
    singbox.ts     process control (unprivileged instance, TUN supervisor)
    live.ts        Clash API WebSocket → connections and speeds
    apps.ts        installed apps / running processes per OS (+ list-apps.jxa / list-apps.ps1)
  pages/           one component per sidebar page
  components/      shared UI (shadcn/ui in components/ui)
src-tauri/
  src/lib.rs       Tauri setup + the few Rust commands
  src/supervisor.rs  elevated TUN supervisor
  capabilities/    exact permissions the webview gets (fixed command arguments only)
scripts/           sing-box fetcher, version sync, icon drawing
```
</details>

## Releasing

[release-please](https://github.com/googleapis/release-please) manages versions and changelogs from conventional commits on `main`, following the same setup as Varden.

1. Merge changes through PRs with conventional titles (`fix:`, `feat:`, or `feat!:` for breaking changes).
2. Release Please opens or updates a release PR with `package.json`, the Rust crate/lockfile versions and `CHANGELOG.md`. Tauri reads the version from `package.json`.
3. Merge the release PR to create the tag and GitHub Release. The same workflow calls the installer build for all five targets, so it also works with the built-in `GITHUB_TOKEN`.

Config: `release-please-config.json` and `.release-please-manifest.json`. Pre-1.0 breaking changes bump the minor version. Release PR CI is explicitly dispatched because bot-created PRs do not trigger it automatically. GitHub Actions must be allowed to create PRs under Settings → Actions → General. An optional `RELEASE_PLEASE_TOKEN` can replace the built-in token.

The build workflow also supports manual rebuilds: select **build → Run workflow**, then enter an existing release tag. Leave the tag empty for CI artifacts only. Desktop builds are unsigned; inspect the installers before sharing them.

## Contributing

Contributions are welcome, whether bug reports, protocol support, UI polish or docs.

1. **Discuss first** for anything non-trivial: open an issue describing the problem or idea.
2. **Fork, then branch** from `main` (`feat/hysteria2-ports`, `fix/tun-dns`…).
3. **Set up** with the steps in [Development](#development).
4. **Make the change**, keeping to the project's conventions:
   - `src/core/config.ts` stays a **pure function**: no I/O, covered by tests. New routing features start there.
   - New link formats get sample links in `links.test.ts`. The suite also runs them through `sing-box check`.
   - Keep Rust to what Tauri can't do from TypeScript, and comment it for non-Rust readers.
   - Shell commands the webview may run are allow-listed with **fixed arguments** in `src-tauri/capabilities/default.json`. Never add free-form ones.
   - Dependencies are kept few on purpose; please ask before adding a heavy one.
5. **Check:** `pnpm test`, `pnpm build` (type-check) and, if you touched Rust, `cargo test`.
6. **Commit** with [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`, `refactor:`…) and open a PR explaining *what* and *why*. Include screenshots for UI changes.

**Reporting bugs:** include your OS, the app version, steps to reproduce and the relevant lines from the **Logs** page. Remove server addresses and credentials first.

**Security issues:** please don't open a public issue. Use [GitHub's private vulnerability reporting](https://github.com/ars2062/switchyard/security/advisories/new) instead.

## Roadmap

- [ ] Code signing / notarization
- [ ] Periodic refresh of remote rule-sets
- [ ] Hysteria2 port hopping (`host:443,20000-30000`)
- [ ] Optional IPv6 in TUN mode
- [ ] Windows on ARM builds

## Acknowledgements

Switchyard is a UI around **[sing-box](https://github.com/SagerNet/sing-box)** by SagerNet, which does all the actual networking. Installers ship the unmodified sing-box binary as a separate program; sing-box is licensed under the [GPL-3.0](https://github.com/SagerNet/sing-box/blob/main/LICENSE) and its source is available from that repository. Also built with Tauri, React, shadcn/ui and Lucide icons.

## License

[MIT](LICENSE) © 2026 Arshia
