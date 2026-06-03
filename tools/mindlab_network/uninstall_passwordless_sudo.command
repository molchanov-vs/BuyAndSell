#!/bin/zsh
set -euo pipefail

RUNNER_PATH="/usr/local/libexec/mindlab-network-runner"
INSTALL_DIR="/usr/local/libexec/mindlab-network"
SUDOERS_FILE="/etc/sudoers.d/mindlab-network"

if [[ "$(id -u)" != "0" ]]; then
  clear
  echo "MindLab: удаление запуска сети без пароля"
  echo ""
  echo "macOS попросит пароль администратора, чтобы удалить sudoers правило и helper."
  echo ""
  exec sudo "$0"
fi

rm -f "$SUDOERS_FILE"
rm -f "$RUNNER_PATH"
rm -rf "$INSTALL_DIR"

visudo -cf /etc/sudoers >/dev/null

echo ""
echo "Готово. Passwordless запуск сети MindLab удален."
echo ""
echo "Нажмите Enter, чтобы закрыть окно."
read -r _
