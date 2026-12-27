#!/usr/bin/env bash
# Starts VisualGuard, bound to 127.0.0.1 only. Usage: scripts/start.sh [--port N] [--no-browser]
. "$(dirname "$0")/common.sh"

port=5290; browser=1
while [ $# -gt 0 ]; do
  case "$1" in
    --port) port=$2; shift 2 ;;
    --no-browser) browser=0; shift ;;
    *) die "$(msg "未知的參數：$1" "Unknown argument: $1")" ;;
  esac
done
[ -x "$APP/VisualGuard.Api" ] || die "$(msg '尚未安裝，請先執行 scripts/install.sh' 'Not installed; run scripts/install.sh first')"

if running; then
  port=$RUNNING_PORT
  echo "$(msg "VisualGuard 已在執行（PID $RUNNING_PID）" "VisualGuard is already running (PID $RUNNING_PID)")"
else
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then die "$(msg "連接埠 $port 已被占用，請用 --port 指定其他值" "Port $port is in use; choose another with --port")"; fi
  mkdir -p "$DATA/logs"
  cd "$APP"
  VISUALGUARD_DATA="$DATA" VisualGuard__Port="$port" DOTNET_CLI_TELEMETRY_OPTOUT=1 \
    nohup "$APP/VisualGuard.Api" > "$DATA/logs/visualguard.log" 2> "$DATA/logs/visualguard.err.log" < /dev/null &
  pid=$!
  echo "$pid $port" > "$PIDFILE"
  ready=0
  for _ in $(seq 1 60); do
    kill -0 "$pid" 2>/dev/null || break
    if node -e "fetch('http://127.0.0.1:$port/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; then ready=1; break; fi
    sleep 0.5
  done
  [ $ready -eq 1 ] || die "$(msg "啟動失敗，請查看 $DATA/logs" "Start failed; see $DATA/logs")"
  echo "$(msg "VisualGuard 已啟動（PID $pid）" "VisualGuard started (PID $pid)")"
fi

url="http://127.0.0.1:$port/"
if [ $browser -eq 1 ]; then
  opener=xdg-open; [ "$(uname)" = Darwin ] && opener=open
  if command -v $opener >/dev/null && $opener "$url?token=$(tr -d '[:space:]' < "$DATA/api-token")" >/dev/null 2>&1; then echo "$(msg "已在瀏覽器開啟 $url" "Opened $url in the browser")"; exit 0; fi
fi
echo "$(msg "網址：$url （首次進入需附上 ?token=，內容在 $DATA/api-token）" "Address: $url (add ?token= the first time; the value is in $DATA/api-token)")"
