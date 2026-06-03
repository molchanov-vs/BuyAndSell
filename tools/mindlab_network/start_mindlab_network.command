#!/bin/zsh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
GAME_URL="${1:-${MINDLAB_GAME_URL:-http://mindlab.lan:3000}}"
INTERFACE="${MINDLAB_INTERFACE:-auto}"
HOST_IP="${MINDLAB_HOST_IP:-10.10.0.1}"
INTERNET_INTERFACE="${MINDLAB_INTERNET_INTERFACE:-en0}"

clear
echo "MindLab: запуск игровой сети"
echo ""
echo "Проверка:"
echo "1. MacBook подключен к HUAWEI по Wi-Fi."
echo "2. Кабель идет из USB-C хаба MacBook в LAN-порт Archer."
echo "3. DHCP на Archer выключен."
echo ""
echo "Страница игры для планшетов: ${GAME_URL}"
echo ""
echo "Сейчас macOS попросит пароль администратора."
echo ""

sudo /usr/sbin/networksetup -setdnsservers Wi-Fi 8.8.8.8 1.1.1.1 >/dev/null 2>&1 || true
sudo /usr/bin/dscacheutil -flushcache >/dev/null 2>&1 || true
sudo /usr/bin/killall -HUP mDNSResponder >/dev/null 2>&1 || true

sudo /usr/bin/python3 "$DIR/mindlab_network.py" \
  --interface "$INTERFACE" \
  --host-ip "$HOST_IP" \
  --game-url "$GAME_URL" \
  --internet-interface "$INTERNET_INTERFACE"

echo ""
echo "Нажмите Enter, чтобы закрыть окно."
read -r _
