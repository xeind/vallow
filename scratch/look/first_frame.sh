#!/bin/sh
# Starts Vallow on fixture-health with fresh state in a new Rex pane, waits,
# prints which panel the first frame focuses, and closes the pane.
# Usage: sh scratch/look/first_frame.sh [runs] [wait-seconds]
runs=${1:-5}
wait=${2:-4}
root=/Users/xein/dev/vallow.nvim/tests/fixture-health
here=$(cd "$(dirname "$0")/../.." && pwd)
i=0
while [ "$i" -lt "$runs" ]; do
  i=$((i + 1))
  state=$(mktemp -d /tmp/vallow-s7.XXXXXX)
  block=$(rex split -b "$REX_BLOCK" --split=right --ratio 60 --focus=false --json -c "$root" \
    --env VALLOW_STATE="$state" --env VALLOW_CONFIG=/nonexistent/config.json \
    -- node "$here/src/main.ts" | sed -n 's/.*"\(block:[0-9a-f-]*\)".*/\1/p' | tail -1)
  sleep "$wait"
  rex capture -b "$block" --trim > "$state/screen.txt"
  rex block close "$block"
  # the selected row and the detail heading name the focused finding
  printf 'run %s: %s | %s | %s\n' "$i" "$(grep -m1 '│▌' "$state/screen.txt" | tr -s ' ')" \
    "$(grep '╭─' "$state/screen.txt" | sed -n 2p | tr -s '─ ')" "$state/screen.txt"
done
