#!/usr/bin/env sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
NETWORK_DIR="$ROOT_DIR/tools/mindlab_network"
NETWORK_START="$NETWORK_DIR/start_mindlab_network_background.sh"
NETWORK_STOP="$NETWORK_DIR/stop_mindlab_network_background.sh"
NETWORK_PID_FILE="/tmp/mindlab_network.pid"
NETWORK_HELPER="${MINDLAB_NETWORK_HELPER:-/usr/local/libexec/mindlab-network-runner}"

PORT="${PORT:-3000}"
WITH_NETWORK="${WITH_NETWORK:-1}"
SKIP_BUILD="${SKIP_BUILD:-0}"
KEEP_NETWORK_ON_EXIT="${KEEP_NETWORK_ON_EXIT:-0}"
DISABLE_MDNS="${DISABLE_MDNS:-1}"
MDNS_HOST="${MDNS_HOST:-mindlab.lan}"
MINDLAB_GAME_URL="${MINDLAB_GAME_URL:-http://mindlab.lan:$PORT}"
MINDLAB_HOST_IP="${MINDLAB_HOST_IP:-10.10.0.1}"
MINDLAB_INTERFACE="${MINDLAB_INTERFACE:-auto}"
MINDLAB_INTERNET_INTERFACE="${MINDLAB_INTERNET_INTERFACE:-en0}"
NETWORK_STARTED_BY_SCRIPT=0

usage() {
  cat <<EOF
MindLab classroom launcher

Usage:
  ./run_classroom.sh [--game-only] [--no-build]

Options:
  --game-only  Запустить только игру, без игровой сети.
  --no-build   Не пересобирать клиент перед запуском.
  --help       Показать эту справку.

Environment:
  PORT=3000
  MINDLAB_GAME_URL=http://mindlab.lan:3000
  MINDLAB_HOST_IP=10.10.0.1
  MINDLAB_INTERFACE=auto
  MINDLAB_INTERNET_INTERFACE=en0
  MINDLAB_NETWORK_HELPER=/usr/local/libexec/mindlab-network-runner
  MINDLAB_AUTO_SYNC_HELPER=1
  KEEP_NETWORK_ON_EXIT=1
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --game-only)
      WITH_NETWORK=0
      ;;
    --no-build)
      SKIP_BUILD=1
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "Неизвестный аргумент: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
  shift
done

network_is_running() {
  [ -f "$NETWORK_PID_FILE" ] || return 1
  pid=$(cat "$NETWORK_PID_FILE" 2>/dev/null || true)
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null
}

network_helper_is_available() {
  [ -x "$NETWORK_HELPER" ] || return 1
  sudo -n "$NETWORK_HELPER" status >/dev/null 2>&1
}

sync_network_helper() {
  [ "${MINDLAB_AUTO_SYNC_HELPER:-1}" = "1" ] || return 0
  [ "$WITH_NETWORK" = "1" ] || return 0

  if [ -x "$NETWORK_HELPER" ] && sudo -n "$NETWORK_HELPER" sync >/dev/null 2>&1; then
    echo "Passwordless helper обновлен из текущего проекта."
    return 0
  fi

  if [ -x "$NETWORK_DIR/install_passwordless_sudo.command" ]; then
    echo "Устанавливаю или обновляю passwordless helper для сети MindLab..."
    MINDLAB_INSTALL_QUIET=1 "$NETWORK_DIR/install_passwordless_sudo.command"
    return 0
  fi

  echo "Installer passwordless helper не найден; сеть будет запускаться обычным sudo." >&2
}

start_network() {
  if network_helper_is_available; then
    echo "Использую passwordless helper: $NETWORK_HELPER"
    sudo -n "$NETWORK_HELPER" start \
      --interface "$MINDLAB_INTERFACE" \
      --host-ip "$MINDLAB_HOST_IP" \
      --game-url "$MINDLAB_GAME_URL" \
      --internet-interface "$MINDLAB_INTERNET_INTERFACE"
    return
  fi

  sudo env \
    MINDLAB_GAME_URL="$MINDLAB_GAME_URL" \
    MINDLAB_HOST_IP="$MINDLAB_HOST_IP" \
    MINDLAB_INTERFACE="$MINDLAB_INTERFACE" \
    MINDLAB_INTERNET_INTERFACE="$MINDLAB_INTERNET_INTERFACE" \
    "$NETWORK_START"
}

stop_network() {
  if network_helper_is_available; then
    sudo -n "$NETWORK_HELPER" stop || true
    return
  fi

  sudo "$NETWORK_STOP" || true
}

cleanup() {
  status=$?
  trap - EXIT INT TERM

  if [ "$NETWORK_STARTED_BY_SCRIPT" = "1" ] && [ "$KEEP_NETWORK_ON_EXIT" != "1" ]; then
    echo
    echo "Останавливаю игровую сеть MindLab..."
    stop_network
  elif [ "$NETWORK_STARTED_BY_SCRIPT" = "1" ]; then
    echo
    echo "Игровая сеть MindLab оставлена запущенной."
  fi

  exit "$status"
}

trap cleanup EXIT INT TERM

cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js не найден. Установите Node.js 18 или новее и запустите скрипт снова." >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "npm не найден. Установите Node.js вместе с npm и запустите скрипт снова." >&2
  exit 1
fi

if [ "$WITH_NETWORK" = "1" ] && ! command -v sudo >/dev/null 2>&1; then
  echo "sudo не найден. Запустите с --game-only или настройте запуск сети вручную." >&2
  exit 1
fi

if [ "$WITH_NETWORK" = "1" ] && [ ! -x "$NETWORK_START" ]; then
  echo "Скрипт сети не найден или не исполняемый: $NETWORK_START" >&2
  exit 1
fi

echo "Запуск MindLab Buy & Sell"
echo "Папка: $ROOT_DIR"
echo "Порт игры: $PORT"

if [ "$WITH_NETWORK" = "1" ]; then
  echo "Игровая сеть: включена"
  echo "Адрес для планшетов: http://mindlab.lan"
  echo "Прямая ссылка: $MINDLAB_GAME_URL"
else
  echo "Игровая сеть: выключена"
fi

if [ "$DISABLE_MDNS" = "1" ]; then
  echo "mDNS: выключен, используется прямой IP или mindlab.lan"
fi

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  echo "Устанавливаю зависимости сервера..."
  npm install
fi

if [ ! -d "$ROOT_DIR/client/node_modules" ]; then
  echo "Устанавливаю зависимости клиента..."
  npm install --prefix client
fi

if [ "$SKIP_BUILD" = "1" ]; then
  echo "Сборка клиента пропущена."
else
  echo "Собираю клиент..."
  npm run build
fi

echo "Проверяю порт $PORT..."
node server/platform/freePort.js "$PORT"

if [ "$WITH_NETWORK" = "1" ]; then
  sync_network_helper

  NETWORK_WAS_RUNNING=0
  if network_is_running; then
    NETWORK_WAS_RUNNING=1
  fi

  echo
  echo "Запускаю игровую сеть MindLab. macOS может попросить пароль администратора."
  start_network

  if [ "$NETWORK_WAS_RUNNING" = "0" ]; then
    NETWORK_STARTED_BY_SCRIPT=1
  fi
fi

LOCAL_IP=$(node -e "const os=require('node:os'); const nets=os.networkInterfaces(); for (const addresses of Object.values(nets)) for (const a of addresses || []) if (a.family === 'IPv4' && !a.internal) { console.log(a.address); process.exit(0); } console.log('localhost');")

echo
echo "Игра запускается:"
echo "  Ученики локально:  http://localhost:$PORT/"
echo "  Учитель локально:  http://localhost:$PORT/teacher"
echo "  В локальной сети:  http://$LOCAL_IP:$PORT/"
echo "  Учитель в сети:    http://$LOCAL_IP:$PORT/teacher"

if [ "$WITH_NETWORK" = "1" ]; then
  echo "  Планшеты Archer:   http://mindlab.lan"
  echo "  Прямой IP Archer:  http://$MINDLAB_HOST_IP:$PORT/"
fi

echo
echo "Для остановки игры нажмите Ctrl+C."
if [ "$WITH_NETWORK" = "1" ] && [ "$KEEP_NETWORK_ON_EXIT" != "1" ]; then
  echo "Игровая сеть будет остановлена вместе с этим скриптом."
fi

PORT="$PORT" \
DISABLE_MDNS="$DISABLE_MDNS" \
MDNS_HOST="$MDNS_HOST" \
MINDLAB_GAME_URL="$MINDLAB_GAME_URL" \
npm run dev
