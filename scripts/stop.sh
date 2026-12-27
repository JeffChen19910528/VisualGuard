#!/usr/bin/env bash
# Stops VisualGuard and everything it started.
. "$(dirname "$0")/common.sh"

if ! running; then echo "$(msg 'VisualGuard 沒有在執行' 'VisualGuard is not running')"; rm -f "$PIDFILE"; exit 0; fi

descendants() { local child; for child in $(pgrep -P "$1" || true); do descendants "$child"; echo "$child"; done; }
tree="$(descendants "$RUNNING_PID") $RUNNING_PID"
kill $tree 2>/dev/null || true
for _ in $(seq 1 20); do kill -0 "$RUNNING_PID" 2>/dev/null || break; sleep 0.25; done
kill -9 $tree 2>/dev/null || true
rm -f "$PIDFILE"
echo "$(msg 'VisualGuard 已停止' 'VisualGuard stopped')"
