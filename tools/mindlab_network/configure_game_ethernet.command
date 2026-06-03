#!/bin/zsh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
INTERFACE="${MINDLAB_INTERFACE:-auto}"
HOST_IP="${MINDLAB_HOST_IP:-10.10.0.1}"
INTERNET_INTERFACE="${MINDLAB_INTERNET_INTERFACE:-en0}"

clear
echo "MindLab: настройка USB-Ethernet как игрового порта"
echo ""
if [[ "$INTERFACE" == "auto" ]]; then
  echo "Будет автоматически найден и настроен USB-Ethernet:"
else
  echo "Будет настроен только интерфейс ${INTERFACE}:"
fi
echo "  IP: ${HOST_IP}"
echo "  Mask: 255.255.255.0"
echo "  Router: пусто"
echo ""
echo "Перед запуском подключите USB-C хаб и кабель в LAN-порт Archer."
echo "Wi-Fi и интернет HUAWEI не трогаются."
echo "macOS попросит пароль администратора."
echo ""

sudo /usr/sbin/networksetup -setdnsservers Wi-Fi 8.8.8.8 1.1.1.1 >/dev/null 2>&1 || true
sudo /usr/bin/dscacheutil -flushcache >/dev/null 2>&1 || true
sudo /usr/bin/killall -HUP mDNSResponder >/dev/null 2>&1 || true

sudo /usr/bin/python3 "$DIR/mindlab_network.py" \
  --interface "$INTERFACE" \
  --host-ip "$HOST_IP" \
  --internet-interface "$INTERNET_INTERFACE" \
  --configure-only

echo ""
echo "Готово. USB-Ethernet настроен как игровой порт."
echo "Теперь можно запускать игровую сеть."
echo ""
echo "Нажмите Enter, чтобы закрыть окно."
read -r _
