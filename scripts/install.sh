#!/usr/bin/env bash
# Installs VisualGuard on Linux or macOS. This is the only step that needs the network.
# Usage: scripts/install.sh [--skip-browsers] [browser ...]   (default: chromium firefox webkit)
. "$(dirname "$0")/common.sh"

skip=0; browsers=()
for arg in "$@"; do
  case "$arg" in --skip-browsers) skip=1 ;; *) browsers+=("$arg") ;; esac
done
[ ${#browsers[@]} -gt 0 ] || browsers=(chromium firefox webkit)

if running; then die "$(msg 'VisualGuard 正在執行，請先執行 scripts/stop.sh' 'VisualGuard is running; run scripts/stop.sh first')"; fi
command -v node >/dev/null || die "$(msg '找不到 Node.js，請安裝 Node.js 22 LTS 以上版本' 'Node.js not found; install Node.js 22 LTS or newer')"
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=12)?0:1)' || die "$(msg "Node.js 版本過舊（$(node -v)），需要 22.12 以上" "Node.js $(node -v) is too old; 22.12 or newer is required")"
command -v dotnet >/dev/null || die "$(msg '找不到 .NET，請安裝 .NET 10 SDK' '.NET not found; install the .NET 10 SDK')"
dotnet --list-runtimes | grep -q '^Microsoft\.AspNetCore\.App 10\.' || die "$(msg '缺少 ASP.NET Core 10 Runtime' 'The ASP.NET Core 10 runtime is missing')"

# An offline package already contains the built app.
if [ -f "$ROOT/offline-package.txt" ]; then echo "$(msg '離線套件：無需建置或下載。請執行 scripts/start.sh' 'Offline package: nothing to build or download. Run scripts/start.sh')"; exit 0; fi
dotnet --list-sdks | grep -q '^1[0-9]\.' || die "$(msg '從原始碼建置需要 .NET 10 SDK 以上' 'Building from source needs the .NET 10 SDK or newer')"

echo "$(msg '[1/4] 建置瀏覽器 worker' '[1/4] Building the browser worker')"
(cd "$ROOT/src/worker" && npm ci --no-audit --no-fund && npm run build)
if [ $skip -eq 0 ]; then
  echo "$(msg '[2/4] 安裝 Playwright 瀏覽器' '[2/4] Installing Playwright browsers')"
  (cd "$ROOT/src/worker" && npx --no-install playwright install "${browsers[@]}")
  if [ "$(uname)" = Linux ]; then echo "$(msg '    若瀏覽器無法啟動，請安裝系統函式庫：cd src/worker && sudo npx playwright install-deps' '    If a browser will not start, install system libraries: cd src/worker && sudo npx playwright install-deps')"; fi
else
  echo "$(msg '[2/4] 略過瀏覽器下載' '[2/4] Skipping browser download')"
fi
echo "$(msg '[3/4] 建置前端' '[3/4] Building the frontend')"
(cd "$ROOT/src/frontend" && npm ci --no-audit --no-fund && npm run build)
echo "$(msg '[4/4] 發行後端' '[4/4] Publishing the backend')"
dotnet publish "$ROOT/src/backend/VisualGuard.Api" -c Release -o "$APP" --nologo
echo "$(msg '安裝完成。執行 scripts/start.sh 啟動。' 'Installed. Run scripts/start.sh to start.')"
