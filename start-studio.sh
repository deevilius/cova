#!/usr/bin/env sh
# COVA Studio: start it in its own window. Puts a "COVA Studio" launcher on the desktop (Linux and macOS).
# Arguments are passed on to "cova app", e.g. ./start-studio.sh --no-window
set -e
COVA_HOME=$(cd "$(dirname "$0")" && pwd)
cd "$COVA_HOME"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is missing. Install Node.js 22 or 24 first, see docs/contributing/workstation-setup.md."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "First start: installing the npm packages. This takes a few minutes ..."
  npm install --no-audit --no-fund
fi

# writes $2 to the launcher $1 when it is missing or out of date (the repository moved)
write_launcher() {
  if [ "$(cat "$1" 2>/dev/null)" != "$2" ]; then
    printf '%s\n' "$2" >"$1" && chmod +x "$1" && echo "Launcher on your desktop: $(basename "$1")"
  fi
}

desktop=$(xdg-user-dir DESKTOP 2>/dev/null || true)
if [ -z "$desktop" ] || [ ! -d "$desktop" ]; then
  desktop="$HOME/Desktop"
fi
if [ -d "$desktop" ]; then
  if [ "$(uname -s)" = Darwin ]; then
    write_launcher "$desktop/COVA Studio.command" "#!/bin/sh
exec \"$COVA_HOME/start-studio.sh\"" || true
  else
    write_launcher "$desktop/cova-studio.desktop" "[Desktop Entry]
Type=Application
Name=COVA Studio
Comment=COVA Studio, the web app of COVA
Exec=\"$COVA_HOME/start-studio.sh\"
Path=$COVA_HOME
Icon=$COVA_HOME/scripts/studio/cova.png
Terminal=true
Categories=Development;" || true
    # GNOME only starts launchers it trusts
    gio set "$desktop/cova-studio.desktop" metadata::trusted true 2>/dev/null || true
  fi
fi

exec node packages/cli/bin/cova.js app "$@"
