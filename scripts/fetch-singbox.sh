#!/usr/bin/env bash
# Downloads the pinned sing-box into src-tauri/binaries/sing-box-<target-triple>[.exe] (Tauri sidecar naming).
# Usage: scripts/fetch-singbox.sh               # host platform
#        scripts/fetch-singbox.sh --all         # every supported target
#        scripts/fetch-singbox.sh darwin-amd64  # specific targets (os-arch, as in sing-box release names)
# Runs on macOS, Linux and Windows (Git Bash).
set -euo pipefail

VERSION=1.14.2
ALL=(darwin-arm64 darwin-amd64 linux-amd64 linux-arm64 windows-amd64 windows-arm64)
OUT="$(cd "$(dirname "$0")/.." && pwd)/src-tauri/binaries"

# sing-box asset suffix -> Rust target triple. No assoc arrays: macOS bash is 3.2.
triple() {
  case "$1" in
    darwin-arm64) echo aarch64-apple-darwin ;;
    darwin-amd64) echo x86_64-apple-darwin ;;
    linux-amd64) echo x86_64-unknown-linux-gnu ;;
    linux-arm64) echo aarch64-unknown-linux-gnu ;;
    windows-amd64) echo x86_64-pc-windows-msvc ;;
    windows-arm64) echo aarch64-pc-windows-msvc ;;
    *) echo "unsupported target $1" >&2; exit 1 ;;
  esac
}

if [[ "${1:-}" == "--all" ]]; then
  targets=("${ALL[@]}")
elif [[ $# -gt 0 ]]; then
  targets=("$@")
else
  case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; MINGW* | MSYS* | CYGWIN*) os=windows ;; *) echo "unsupported OS" >&2; exit 1 ;; esac
  case "$(uname -m)" in arm64 | aarch64) arch=arm64 ;; x86_64) arch=amd64 ;; *) echo "unsupported arch" >&2; exit 1 ;; esac
  targets=("$os-$arch")
fi

mkdir -p "$OUT"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
for t in "${targets[@]}"; do
  exe=""; ext=tar.gz
  [[ $t == windows-* ]] && exe=.exe ext=zip
  dest="$OUT/sing-box-$(triple "$t")$exe"
  if [[ -x "$dest" ]] && "$dest" version 2>/dev/null | grep -q "$VERSION"; then echo "ok   $dest"; continue; fi
  name="sing-box-$VERSION-$t"
  echo "get  $name"
  curl -fsSL --retry 5 --retry-all-errors -C - -o "$tmp/$name.$ext" \
    "https://github.com/SagerNet/sing-box/releases/download/v$VERSION/$name.$ext"
  if [[ $ext == zip ]]; then unzip -qo "$tmp/$name.$ext" -d "$tmp"; else tar -xzf "$tmp/$name.$ext" -C "$tmp"; fi
  install -m 755 "$tmp/$name/sing-box$exe" "$dest"
done
