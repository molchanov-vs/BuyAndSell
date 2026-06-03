#!/bin/zsh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
PID_FILE="/tmp/mindlab_network.pid"
LOG_FILE="/tmp/mindlab_network.log"
GAME_URL="${MINDLAB_GAME_URL:-http://mindlab.lan:3000}"
INTERFACE="${MINDLAB_INTERFACE:-auto}"
HOST_IP="${MINDLAB_HOST_IP:-10.10.0.1}"
INTERNET_INTERFACE="${MINDLAB_INTERNET_INTERFACE:-en0}"

if [[ -f "$PID_FILE" ]]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [[ -n "$OLD_PID" ]] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "MindLab уже запущен. PID: $OLD_PID"
    exit 0
  fi
fi

: > "$LOG_FILE"
/usr/sbin/networksetup -setdnsservers Wi-Fi 8.8.8.8 1.1.1.1 >/dev/null 2>&1 || true
/usr/bin/dscacheutil -flushcache >/dev/null 2>&1 || true
/usr/bin/killall -HUP mDNSResponder >/dev/null 2>&1 || true

nohup /usr/bin/python3 -u "$DIR/mindlab_network.py" \
  --interface "$INTERFACE" \
  --host-ip "$HOST_IP" \
  --game-url "$GAME_URL" \
  --internet-interface "$INTERNET_INTERFACE" \
  >> "$LOG_FILE" 2>&1 &

PID="$!"
echo "$PID" > "$PID_FILE"
sleep 1

if ! kill -0 "$PID" 2>/dev/null; then
  echo "MindLab не запустился."
  cat "$LOG_FILE"
  exit 1
fi

echo "MindLab запущен."
echo "PID: $PID"
echo "Адрес для планшетов: http://mindlab.lan"
echo "IP игровой сети: $HOST_IP"
echo "Игра: $GAME_URL"
echo "Лог: $LOG_FILE"
cat "$LOG_FILE"
