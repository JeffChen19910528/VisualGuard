#!/usr/bin/env bash
# Shared by the other scripts. Works with the bash 3.2 that ships with macOS.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
APP="$ROOT/app"
DATA="${VISUALGUARD_DATA:-$ROOT/data}"
PIDFILE="$DATA/visualguard.pid"
if [ -d "$ROOT/browsers" ]; then export PLAYWRIGHT_BROWSERS_PATH="$ROOT/browsers"; fi

# Messages are English or Traditional Chinese: VISUALGUARD_LANG (en, zh-TW), else the system locale.
case "${VISUALGUARD_LANG:-${LC_ALL:-${LANG:-}}}" in zh*) VG_ZH=1 ;; *) VG_ZH=0 ;; esac
msg() { if [ "$VG_ZH" = 1 ]; then printf '%s\n' "$1"; else printf '%s\n' "$2"; fi; }
die() { echo "$*" >&2; exit 1; }

# Sets RUNNING_PID and RUNNING_PORT only if the saved process really is the one from this folder.
running() {
  RUNNING_PID=""; RUNNING_PORT=""
  [ -f "$PIDFILE" ] || return 1
  local pid port
  read -r pid port < "$PIDFILE" || true
  case "$(ps -p "$pid" -o command= 2>/dev/null)" in
    "$APP/VisualGuard.Api"*) RUNNING_PID=$pid; RUNNING_PORT=$port ;;
    *) return 1 ;;
  esac
}
