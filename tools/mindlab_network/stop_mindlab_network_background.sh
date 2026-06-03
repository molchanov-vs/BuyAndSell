#!/bin/zsh
set -euo pipefail

PID_FILE="/tmp/mindlab_network.pid"

if [[ ! -f "$PID_FILE" ]]; then
  echo "MindLab не запущен."
  exit 0
fi

PID="$(cat "$PID_FILE" 2>/dev/null || true)"
if [[ -z "$PID" ]] || ! kill -0 "$PID" 2>/dev/null; then
  rm -f "$PID_FILE"
  echo "MindLab уже остановлен."
  exit 0
fi

kill "$PID"
rm -f "$PID_FILE"
echo "MindLab остановлен."
