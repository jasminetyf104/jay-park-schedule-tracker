#!/usr/bin/env bash
# Installs (or removes) two macOS LaunchAgents for this checkout:
#   1. com.jaypark.schedule-update: runs scripts/update.mjs --notify every 6 hours (macOS notification on changes)
#   2. com.jaypark.schedule-serve:  serves this folder on http://127.0.0.1:8765 so Calendar can subscribe to
#                                   http://127.0.0.1:8765/calendar.ics
# Usage: scripts/install-mac-agent.sh [install|uninstall]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$HOME/Library/Logs"
UPDATE_LABEL="com.jaypark.schedule-update"
SERVE_LABEL="com.jaypark.schedule-serve"
PORT=8765

case "${1:-install}" in
  uninstall)
    for label in "$UPDATE_LABEL" "$SERVE_LABEL"; do
      launchctl bootout "gui/$UID/$label" 2>/dev/null || true
      rm -f "$AGENTS/$label.plist"
    done
    echo "Removed LaunchAgents."
    exit 0
    ;;
  install) ;;
  *) echo "Usage: $0 [install|uninstall]" >&2; exit 1 ;;
esac

NODE="$(command -v node)" || { echo "node not found in PATH" >&2; exit 1; }
PYTHON="$(command -v python3)" || { echo "python3 not found in PATH" >&2; exit 1; }
mkdir -p "$AGENTS" "$LOGS"

cat > "$AGENTS/$UPDATE_LABEL.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$UPDATE_LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$ROOT/scripts/update.mjs</string><string>--notify</string></array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>StartInterval</key><integer>21600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOGS/jaypark-update.log</string>
  <key>StandardErrorPath</key><string>$LOGS/jaypark-update.log</string>
</dict></plist>
PLIST

cat > "$AGENTS/$SERVE_LABEL.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$SERVE_LABEL</string>
  <key>ProgramArguments</key><array><string>$PYTHON</string><string>-m</string><string>http.server</string><string>$PORT</string><string>--bind</string><string>127.0.0.1</string><string>--directory</string><string>$ROOT</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOGS/jaypark-serve.log</string>
  <key>StandardErrorPath</key><string>$LOGS/jaypark-serve.log</string>
</dict></plist>
PLIST

for label in "$UPDATE_LABEL" "$SERVE_LABEL"; do
  launchctl bootout "gui/$UID/$label" 2>/dev/null || true
  launchctl bootstrap "gui/$UID" "$AGENTS/$label.plist"
done

echo "Installed from: $ROOT"
echo "Subscribe in Calendar: File > New Calendar Subscription... > http://127.0.0.1:8765/calendar.ics"
echo "Logs: $LOGS/jaypark-update.log"
echo "Note: re-run this script if you move or delete this folder."
