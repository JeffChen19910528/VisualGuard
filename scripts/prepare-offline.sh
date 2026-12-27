#!/usr/bin/env bash
# Builds an offline package (without your data) from an installed folder, for the same OS and CPU.
# Usage: scripts/prepare-offline.sh <empty destination folder>
. "$(dirname "$0")/common.sh"

dest=${1:-}; [ -n "$dest" ] || die "$(msg '請指定目的資料夾' 'Give a destination folder')"
[ -x "$APP/VisualGuard.Api" ] || die "$(msg '請先執行 scripts/install.sh' 'Run scripts/install.sh first')"
if [ -d "$dest" ] && [ -n "$(ls -A "$dest")" ]; then die "$(msg '目的資料夾必須是空的' 'The destination folder must be empty')"; fi
mkdir -p "$dest/src/worker"
dest=$(cd "$dest" && pwd)

for item in app scripts docs fixtures src/worker/dist src/worker/scripts src/worker/node_modules; do cp -R "$ROOT/$item" "$dest/$item"; done
for file in README.md README.zh-TW.md src/worker/package.json; do cp "$ROOT/$file" "$dest/$file"; done

default_cache="$HOME/.cache/ms-playwright"; [ "$(uname)" = Darwin ] && default_cache="$HOME/Library/Caches/ms-playwright"
cache=${PLAYWRIGHT_BROWSERS_PATH:-$default_cache}
mkdir -p "$dest/browsers"
for folder in "$cache"/chromium* "$cache"/firefox* "$cache"/webkit* "$cache"/ffmpeg*; do
  if [ -d "$folder" ]; then cp -R "$folder" "$dest/browsers/"; echo "$(msg "瀏覽器：$(basename "$folder")" "Browser: $(basename "$folder")")"; fi
done
echo "VisualGuard 1.0.0 offline package $(date +%Y-%m-%dT%H:%M:%S)" > "$dest/offline-package.txt"
echo "$(msg "離線套件已建立：$dest" "Offline package created: $dest")"
echo "$(msg '目標電腦仍需先安裝 Node.js 22 LTS 與 ASP.NET Core 10 Runtime。' 'The target computer still needs Node.js 22 LTS and the ASP.NET Core 10 runtime.')"
