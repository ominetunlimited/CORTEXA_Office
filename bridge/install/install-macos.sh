#!/bin/sh
# CORTEXA Scan Bridge installer for macOS. Installs for the current person only. No administrator rights needed.
#   ./install-macos.sh --origin https://office.example.org [--escl http://192.168.1.50/eSCL] [--binary ./cortexa-scan-bridge] [--no-start] [--no-pair]
#   ./install-macos.sh --uninstall [--purge]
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
DIR="${CSB_INSTALL_DIR:-$HOME/Library/Application Support/CORTEXA Scan Bridge}"
PROGRAM="$DIR/cortexa-scan-bridge"; LABEL="org.ominet.cortexa-scan-bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"; LOG="$HOME/Library/Logs/cortexa-scan-bridge.log"
PAIRCMD="$HOME/Applications/CORTEXA Scan pairing code.command"; UIDN="$(id -u)"

if [ "$UNINSTALL" = 1 ]; then
  launchctl bootout "gui/$UIDN/$LABEL" >/dev/null 2>&1 || true
  rm -f "$PLIST" "$PAIRCMD"; rm -rf "$DIR"
  [ "$PURGE" = 1 ] && rm -rf "$HOME/Library/Application Support/CORTEXA Scan Bridge"
  echo "CORTEXA Scan Bridge removed.$([ "$PURGE" = 1 ] || echo ' Settings and pairings were kept. Use --purge to remove them too.')"; exit 0
fi

[ -n "$ORIGINS" ] || { echo "Give the CORTEXA website address, for example: --origin https://office.example.org" >&2; exit 2; }
[ -n "$BIN" ] || BIN="$(dirname "$0")/cortexa-scan-bridge"
[ -f "$BIN" ] || { echo "The program was not found at $BIN. Use --binary to say where it is." >&2; exit 2; }

mkdir -p "$DIR" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs" "$HOME/Applications"
cp "$BIN" "$PROGRAM.new" && chmod 755 "$PROGRAM.new" && mv -f "$PROGRAM.new" "$PROGRAM"
xattr -d com.apple.quarantine "$PROGRAM" >/dev/null 2>&1 || true   # a downloaded program is held back until this is cleared (a notarised build does not need it)
ARGS=""; for o in $ORIGINS; do ARGS="$ARGS --origin $o"; done; for e in $ESCL; do ARGS="$ARGS --escl $e"; done
# shellcheck disable=SC2086
"$PROGRAM" configure $ARGS

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>$PROGRAM</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>StandardOutPath</key><string>$LOG</string>
<key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL
printf '#!/bin/sh\nexec "%s" pair\n' "$PROGRAM" > "$PAIRCMD"; chmod 755 "$PAIRCMD"

if [ "$START" = 1 ]; then
  launchctl bootout "gui/$UIDN/$LABEL" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$UIDN" "$PLIST"
fi
echo "CORTEXA Scan Bridge installed in $DIR"
if [ "$START" = 1 ] && [ "$PAIR" = 1 ]; then
  n=0; until "$PROGRAM" pair --no-open >/dev/null 2>&1 || [ $n -ge 15 ]; do n=$((n+1)); sleep 1; done
  "$PROGRAM" pair || echo "Start the bridge, then open: $PAIRCMD"
else
  echo "To get the pairing code later, open: $PAIRCMD"
fi
