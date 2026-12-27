#!/usr/bin/env bash
# Checks the environment; also runs the built-in diagnostics when the service is up.
. "$(dirname "$0")/common.sh"

problems=0
show() { if [ "$2" -eq 0 ]; then echo "OK   $1  $3"; else echo "FAIL $1  $3"; problems=$((problems + 1)); fi; }
check() { local name=$1 detail=$2; shift 2; if "$@" >/dev/null 2>&1; then show "$name" 0 "$detail"; else show "$name" 1 "$detail"; fi; }

check 'Node.js' "$(node -v 2>/dev/null || true)" command -v node
check 'ASP.NET Core 10' '' bash -c "dotnet --list-runtimes | grep -q '^Microsoft\.AspNetCore\.App 10\.'"
check "$(msg '後端' 'Backend')" "$APP" test -x "$APP/VisualGuard.Api"
check "$(msg '前端' 'Frontend')" 'app/wwwroot' test -f "$APP/wwwroot/index.html"
check 'Worker' 'src/worker/dist' test -f "$ROOT/src/worker/dist/main.js"
check "$(msg 'Worker 依賴' 'Worker dependencies')" 'src/worker/node_modules' test -d "$ROOT/src/worker/node_modules/playwright"

if running; then
  VG_URL="http://127.0.0.1:$RUNNING_PORT/api/diagnostics" VG_LANG="$(msg zh-TW en)" VG_TOKEN="$(tr -d '[:space:]' < "$DATA/api-token")" node -e '
    fetch(process.env.VG_URL, { headers: { "X-Api-Token": process.env.VG_TOKEN, "X-VisualGuard-Lang": process.env.VG_LANG } }).then(r => r.json()).then(checks => {
      let failed = 0;
      for (const c of checks) { const bad = c.status === "Error"; failed += bad; console.log(`${bad ? "FAIL" : "OK  "} ${c.name}  [${c.status}] ${c.detail}`); }
      process.exit(failed ? 1 : 0);
    })' || problems=$((problems + 1))
else
  echo "$(msg '（服務未執行；啟動後可取得瀏覽器與資料庫診斷）' '(The service is not running; start it for browser and database diagnostics)')"
fi
[ $problems -eq 0 ]
