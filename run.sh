#!/usr/bin/env sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$ROOT_DIR"

PORT="${PORT:-3000}"
DISABLE_MDNS="${DISABLE_MDNS:-1}"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js не найден. Установите Node.js 18 или новее и запустите скрипт снова." >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "npm не найден. Установите Node.js вместе с npm и запустите скрипт снова." >&2
  exit 1
fi

echo "Запуск игры MindLab Buy & Sell"
echo "Папка: $ROOT_DIR"
echo "Порт: $PORT"
if [ "$DISABLE_MDNS" = "1" ]; then
  echo "mDNS: выключен, используйте прямой IP-адрес"
fi

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  echo "Устанавливаю зависимости сервера..."
  npm install
fi

if [ ! -d "$ROOT_DIR/client/node_modules" ]; then
  echo "Устанавливаю зависимости клиента..."
  npm install --prefix client
fi

echo "Собираю клиент..."
npm run build

echo "Проверяю порт $PORT..."
node server/platform/freePort.js "$PORT"

LOCAL_IP=$(node -e "const os=require('node:os'); const nets=os.networkInterfaces(); for (const addresses of Object.values(nets)) for (const a of addresses || []) if (a.family === 'IPv4' && !a.internal) { console.log(a.address); process.exit(0); } console.log('localhost');")

echo
echo "Игра запускается:"
echo "  Ученики:  http://localhost:$PORT/"
echo "  Учитель:  http://localhost:$PORT/teacher"
echo "  В сети:   http://$LOCAL_IP:$PORT/"
echo "  Учитель:  http://$LOCAL_IP:$PORT/teacher"
echo
echo "Для остановки нажмите Ctrl+C."
PORT="$PORT" DISABLE_MDNS="$DISABLE_MDNS" npm run dev
