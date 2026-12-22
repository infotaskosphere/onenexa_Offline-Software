#!/usr/bin/env bash
# Copy the OneNexa desktop agent (DSC reading, Documents Depot folder, WhatsApp media, power-on alerts) from the main
# repository into agent/, where the software runs it in the background. Run from this repository's root:
#   scripts/sync-agent.sh ../tasko-commecial
set -euo pipefail
SRC="${1:-../tasko-commecial}/dsc-agent"
[ -f "$SRC/agent.js" ] || { echo "No agent at $SRC"; exit 1; }
rm -rf agent
mkdir -p agent
cp -r "$SRC"/agent.js "$SRC"/apiClient.js "$SRC"/config.js "$SRC"/dscWatcher.js "$SRC"/pcscReader.js \
      "$SRC"/activityTracker.js "$SRC"/modules "$SRC"/assets "$SRC"/package.json agent/
COMMIT=$(git -C "$SRC/.." rev-parse --short HEAD)
VERSION=$(node -p "require('$SRC/package.json').version")
printf 'Copied from infotaskosphere/tasko-commecial dsc-agent %s (commit %s). Do not edit here: change it there and run scripts/sync-agent.sh.\n' "$VERSION" "$COMMIT" > agent/SOURCE.txt
echo "agent/ <- dsc-agent $VERSION ($COMMIT)"
