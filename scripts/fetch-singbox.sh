#!/usr/bin/env bash
# Downloads the pinned sing-box into src-tauri/binaries/sing-box-<target-triple>.
# Usage: scripts/fetch-singbox.sh        # host platform only
#        scripts/fetch-singbox.sh --all  # every supported target
set -euo pipefail

VERSION=1.14.2
OUT="$(cd "$(dirname "$0")/.." && pwd)/src-tauri/binaries"

# sing-box asset suffix -> Rust target triple (Tauri sidecar naming). No assoc arrays: macOS bash is 3.2.
triple() {
  case "$1" in
    darwin-arm64) echo aarch64-apple-darwin ;;
    darwin-amd64) echo x86_64-apple-darwin ;;
    linux-amd64) echo x86_64-unknown-linux-gnu ;;
    linux-arm64) echo aarch64-unknown-linux-gnu ;;
    *) echo "unsupported target $1" >&2; exit 1 ;;
  esac
}

if [[ "${1:-}" == "--all" ]]; then
  targets=(darwin-arm64 darwin-amd64 linux-amd64 linux-arm64)
else
  os=$(uname -s | tr '[:upper:]' '[:lower:]')
  case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; x86_64) arch=amd64 ;; *) echo "unsupported arch" >&2; exit 1 ;; esac
  targets=("$os-$arch")
fi

mkdir -p "$OUT"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
for t in "${targets[@]}"; do
  dest="$OUT/sing-box-$(triple "$t")"
  if [[ -x "$dest" ]] && "$dest" version 2>/dev/null | grep -q "$VERSION"; then echo "ok   $dest"; continue; fi
  name="sing-box-$VERSION-$t"
  echo "get  $name"
  curl -fsSL --retry 5 --retry-all-errors -C - -o "$tmp/$name.tar.gz" \
    "https://github.com/SagerNet/sing-box/releases/download/v$VERSION/$name.tar.gz"
  tar -xzf "$tmp/$name.tar.gz" -C "$tmp"
  install -m 755 "$tmp/$name/sing-box" "$dest"
done
