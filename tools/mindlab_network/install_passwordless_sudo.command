#!/bin/zsh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
TARGET_USER="${SUDO_USER:-$USER}"
INSTALL_DIR="/usr/local/libexec/mindlab-network"
RUNNER_PATH="/usr/local/libexec/mindlab-network-runner"
SUDOERS_FILE="/etc/sudoers.d/mindlab-network"
QUIET="${MINDLAB_INSTALL_QUIET:-0}"
SOURCE_SCRIPT="$DIR/mindlab_network.py"

if [[ "$(id -u)" != "0" ]]; then
  if [[ "$QUIET" != "1" ]]; then
    clear
    echo "MindLab: установка запуска сети без пароля"
    echo ""
    echo "Пароль администратора понадобится один раз, чтобы установить root-owned helper."
    echo "После этого ./run_classroom.sh сможет запускать и останавливать игровую сеть без пароля."
    echo ""
  fi
  exec sudo env MINDLAB_INSTALL_QUIET="$QUIET" "$0"
fi

if [[ -z "$TARGET_USER" || "$TARGET_USER" == "root" ]]; then
  echo "Не удалось определить пользователя для sudoers." >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
install -m 755 "$SOURCE_SCRIPT" "$INSTALL_DIR/mindlab_network.py"

cat > "$RUNNER_PATH" <<'RUNNER'
#!/bin/zsh
set -euo pipefail

PY_SCRIPT="/usr/local/libexec/mindlab-network/mindlab_network.py"
SOURCE_SCRIPT="__SOURCE_SCRIPT__"
PID_FILE="/tmp/mindlab_network.pid"
LOG_FILE="/tmp/mindlab_network.log"

usage() {
  echo "Usage: mindlab-network-runner start|stop|status [options]" >&2
}

validate_interface() {
  [[ "$1" == "auto" || "$1" =~ '^en[0-9]+$' ]]
}

validate_ip() {
  /usr/bin/python3 - "$1" <<'PY'
import ipaddress
import sys

try:
    ipaddress.IPv4Address(sys.argv[1])
except Exception:
    sys.exit(1)
PY
}

network_is_running() {
  [[ -f "$PID_FILE" ]] || return 1
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  [[ -n "$pid" ]] || return 1
  kill -0 "$pid" 2>/dev/null
}

cmd="${1:-}"
if [[ -n "$cmd" ]]; then
  shift
fi

case "$cmd" in
  status)
    if network_is_running; then
      echo "MindLab network is running. PID: $(cat "$PID_FILE")"
    else
      echo "MindLab network is not running."
    fi
    exit 0
    ;;

  stop)
    if ! [[ -f "$PID_FILE" ]]; then
      echo "MindLab не запущен."
      exit 0
    fi

    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [[ -z "$pid" ]] || ! kill -0 "$pid" 2>/dev/null; then
      rm -f "$PID_FILE"
      echo "MindLab уже остановлен."
      exit 0
    fi

    kill "$pid"
    rm -f "$PID_FILE"
    echo "MindLab остановлен."
    exit 0
    ;;

  sync)
    if [[ ! -f "$SOURCE_SCRIPT" ]]; then
      echo "Источник helper не найден: $SOURCE_SCRIPT" >&2
      exit 1
    fi

    install -m 755 "$SOURCE_SCRIPT" "$PY_SCRIPT"
    chown root:wheel "$PY_SCRIPT"
    echo "MindLab helper обновлен из $SOURCE_SCRIPT"
    exit 0
    ;;

  start)
    INTERFACE="auto"
    HOST_IP="10.10.0.1"
    GAME_URL="http://mindlab.lan:3000"
    INTERNET_INTERFACE="en0"

    while [[ "$#" -gt 0 ]]; do
      case "$1" in
        --interface)
          INTERFACE="${2:-}"
          shift 2
          ;;
        --host-ip)
          HOST_IP="${2:-}"
          shift 2
          ;;
        --game-url)
          GAME_URL="${2:-}"
          shift 2
          ;;
        --internet-interface)
          INTERNET_INTERFACE="${2:-}"
          shift 2
          ;;
        *)
          echo "Неизвестный аргумент: $1" >&2
          usage
          exit 2
          ;;
      esac
    done

    validate_interface "$INTERFACE" || { echo "Некорректный interface: $INTERFACE" >&2; exit 2; }
    validate_interface "$INTERNET_INTERFACE" || { echo "Некорректный internet interface: $INTERNET_INTERFACE" >&2; exit 2; }
    validate_ip "$HOST_IP" || { echo "Некорректный host IP: $HOST_IP" >&2; exit 2; }
    [[ "$GAME_URL" == http://* || "$GAME_URL" == https://* ]] || { echo "Некорректный game URL: $GAME_URL" >&2; exit 2; }

    if network_is_running; then
      echo "MindLab уже запущен. PID: $(cat "$PID_FILE")"
      exit 0
    fi

    : > "$LOG_FILE"
    /usr/sbin/networksetup -setdnsservers Wi-Fi 8.8.8.8 1.1.1.1 >/dev/null 2>&1 || true
    /usr/bin/dscacheutil -flushcache >/dev/null 2>&1 || true
    /usr/bin/killall -HUP mDNSResponder >/dev/null 2>&1 || true

    nohup /usr/bin/python3 -u "$PY_SCRIPT" \
      --interface "$INTERFACE" \
      --host-ip "$HOST_IP" \
      --game-url "$GAME_URL" \
      --internet-interface "$INTERNET_INTERFACE" \
      >> "$LOG_FILE" 2>&1 &

    pid="$!"
    echo "$pid" > "$PID_FILE"
    sleep 1

    if ! kill -0 "$pid" 2>/dev/null; then
      echo "MindLab не запустился."
      cat "$LOG_FILE"
      exit 1
    fi

    echo "MindLab запущен."
    echo "PID: $pid"
    echo "Адрес для планшетов: http://mindlab.lan"
    echo "IP игровой сети: $HOST_IP"
    echo "Игра: $GAME_URL"
    echo "Лог: $LOG_FILE"
    cat "$LOG_FILE"
    exit 0
    ;;

  *)
    usage
    exit 2
    ;;
esac
RUNNER

/usr/bin/python3 - "$RUNNER_PATH" "$SOURCE_SCRIPT" <<'PY'
from pathlib import Path
import sys

runner_path = Path(sys.argv[1])
source_script = sys.argv[2]
runner_path.write_text(
    runner_path.read_text().replace("__SOURCE_SCRIPT__", source_script),
    encoding="utf-8",
)
PY

chmod 755 "$RUNNER_PATH"
chown root:wheel "$RUNNER_PATH" "$INSTALL_DIR/mindlab_network.py"

cat > "$SUDOERS_FILE" <<EOF
$TARGET_USER ALL=(root) NOPASSWD: $RUNNER_PATH start *, $RUNNER_PATH stop, $RUNNER_PATH status, $RUNNER_PATH sync
EOF
chmod 440 "$SUDOERS_FILE"

visudo -cf "$SUDOERS_FILE" >/dev/null
visudo -cf /etc/sudoers >/dev/null

echo ""
echo "Готово."
echo "Пользователь $TARGET_USER теперь может запускать сеть MindLab без пароля:"
echo "  ./run_classroom.sh --no-build"
echo ""
if [[ "$QUIET" != "1" ]]; then
  echo "Нажмите Enter, чтобы закрыть окно."
  read -r _
fi
