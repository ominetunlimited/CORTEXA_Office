#!/bin/sh
# CORTEXA Scan Bridge installer for Linux. Installs for the current person only. No administrator rights needed.
#   ./install-linux.sh --origin https://office.example.org [--escl http://192.168.1.50/eSCL] [--binary ./cortexa-scan-bridge] [--no-start] [--no-pair]
#   ./install-linux.sh --uninstall [--purge]
set -eu
ORIGINS=""; ESCL=""; BIN=""; START=1; PAIR=1; UNINSTALL=0; PURGE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --origin) ORIGINS="$ORIGINS $2"; shift 2 ;;
    --escl) ESCL="$ESCL $2"; shift 2 ;;
    --binary) BIN="$2"; shift 2 ;;
    --no-start) START=0; shift ;;
    --no-pair) PAIR=0; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    --purge) PURGE=1; shift ;;
    -h|--help) sed -n '2,5p' "$0"; exit 0 ;;
    *) echo "Unknown option $1" >&2; exit 2 ;;
  esac
done
CFG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
DIR="${CSB_INSTALL_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/cortexa-scan-bridge}"
PROGRAM="$DIR/cortexa-scan-bridge"; LINK="$HOME/.local/bin/cortexa-scan-bridge"
UNIT_DIR="$CFG_HOME/systemd/user"; UNIT="$UNIT_DIR/cortexa-scan-bridge.service"
AUTOSTART="$CFG_HOME/autostart/cortexa-scan-bridge.desktop"; MENU="${XDG_DATA_HOME:-$HOME/.local/share}/applications/cortexa-scan-pairing.desktop"
have_systemd() { command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; }

if [ "$UNINSTALL" = 1 ]; then
  if have_systemd; then systemctl --user disable --now cortexa-scan-bridge.service >/dev/null 2>&1 || true; fi
  pkill -u "$(id -u)" -f "$PROGRAM" >/dev/null 2>&1 || true
  rm -f "$UNIT" "$AUTOSTART" "$MENU" "$LINK"; rm -rf "$DIR"
  [ "$PURGE" = 1 ] && rm -rf "$CFG_HOME/cortexa-scan-bridge"
  have_systemd && systemctl --user daemon-reload >/dev/null 2>&1 || true
  echo "CORTEXA Scan Bridge removed.$([ "$PURGE" = 1 ] || echo ' Settings and pairings were kept. Use --purge to remove them too.')"; exit 0
fi

[ -n "$ORIGINS" ] || { echo "Give the CORTEXA website address, for example: --origin https://office.example.org" >&2; exit 2; }
[ -n "$BIN" ] || BIN="$(dirname "$0")/cortexa-scan-bridge"
[ -f "$BIN" ] || { echo "The program was not found at $BIN. Use --binary to say where it is." >&2; exit 2; }

mkdir -p "$DIR" "$HOME/.local/bin"
cp "$BIN" "$PROGRAM.new" && chmod 755 "$PROGRAM.new" && mv -f "$PROGRAM.new" "$PROGRAM"   # replaces a running copy safely
ln -sf "$PROGRAM" "$LINK"
ARGS=""; for o in $ORIGINS; do ARGS="$ARGS --origin $o"; done; for e in $ESCL; do ARGS="$ARGS --escl $e"; done
# shellcheck disable=SC2086
"$PROGRAM" configure $ARGS

mkdir -p "$(dirname "$MENU")"
cat > "$MENU" <<DESK
[Desktop Entry]
Type=Application
Name=CORTEXA Scan: pairing code
Comment=Show the code that connects CORTEXA Scan to this computer's scanners
Exec=$PROGRAM pair
Terminal=true
Categories=Utility;
DESK

if have_systemd; then
  mkdir -p "$UNIT_DIR"
  cat > "$UNIT" <<UNITFILE
[Unit]
Description=CORTEXA Scan Bridge

[Service]
ExecStart=$PROGRAM
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
UNITFILE
  if [ "$START" = 1 ]; then systemctl --user daemon-reload; systemctl --user enable cortexa-scan-bridge.service >/dev/null 2>&1; systemctl --user restart cortexa-scan-bridge.service; fi
else
  mkdir -p "$(dirname "$AUTOSTART")"
  cat > "$AUTOSTART" <<DESK
[Desktop Entry]
Type=Application
Name=CORTEXA Scan Bridge
Exec=$PROGRAM
X-GNOME-Autostart-enabled=true
DESK
  if [ "$START" = 1 ]; then pkill -u "$(id -u)" -f "$PROGRAM$" >/dev/null 2>&1 || true; nohup "$PROGRAM" >/dev/null 2>&1 & fi
fi

echo "CORTEXA Scan Bridge installed in $DIR"
if [ "$START" = 1 ] && [ "$PAIR" = 1 ]; then
  n=0; until "$PROGRAM" pair >/dev/null 2>&1 || [ $n -ge 15 ]; do n=$((n+1)); sleep 1; done
  "$PROGRAM" pair || echo "Start the bridge, then run: cortexa-scan-bridge pair"
else
  echo "To get the pairing code later, run: $PROGRAM pair"
fi
