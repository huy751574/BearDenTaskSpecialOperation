#!/usr/bin/env bash
# Checks this machine, builds the agents and says what to do next. Changes nothing outside this folder.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
need() { command -v "$1" >/dev/null 2>&1 && echo "ok       $1" || { echo "MISSING  $1 - $2"; return 1; }; }
need node "install Node.js 20 or newer: https://nodejs.org"
need git "install Git"
need claude "install Claude Code to let agents run tasks (the rest works without it)" || true
[ "$(node -p "process.versions.node.split('.')[0]")" -ge 20 ] || { echo "Node 20 or newer is needed"; exit 1; }
node "$here/den.mjs" build
node "$here/den.mjs" doctor
cat <<EOF

Ready. Next:
  alias den='node "$here/den.mjs"'
  den init --name "Your Company" --mission "What it is for"
  den ui
  den task new --title ".." --assignee builder --goal ".." --done ".."
EOF
