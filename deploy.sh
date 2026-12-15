#!/usr/bin/env bash
# Brings the Volume Slider card from this repo into the running Home Assistant.
# Meant for production: run it in the “Advanced SSH & Web Terminal” add-on.
#
#   cd /config/ha-volume-slider && ./deploy.sh
#
# Steps: git pull → card to /config/www/ → point the dashboard resource at the new
#        version (?v=<commit>), so browsers load the new file without a restart.
# Only overwrites the card's own file, nothing else in /config.

set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
CONFIG_DIR="${CONFIG_DIR:-/config}"
CARD_FILE="volume-slider-card.js"
RESOURCE_URL="/local/$CARD_FILE"

echo "→ Pulling latest changes"
git -C "$REPO_DIR" pull --ff-only

VERSION="$(git -C "$REPO_DIR" rev-parse --short HEAD)"

echo "→ Copying $CARD_FILE to $CONFIG_DIR/www/"
mkdir -p "$CONFIG_DIR/www"
cp "$REPO_DIR/dist/$CARD_FILE" "$CONFIG_DIR/www/$CARD_FILE"

manual_steps() {
  echo "→ Please set the resource by hand:"
  echo "  Settings → Dashboards → ⋮ → Resources → $RESOURCE_URL?v=$VERSION (JavaScript module)"
}

if [ -n "${SUPERVISOR_TOKEN:-}" ] && command -v python3 >/dev/null 2>&1; then
  echo "→ Updating dashboard resource"
  python3 "$REPO_DIR/scripts/update_resource.py" "$RESOURCE_URL" "$VERSION" || manual_steps
else
  manual_steps
fi

echo "Done ($VERSION). Reload the browser (Companion App: reload frontend)."
