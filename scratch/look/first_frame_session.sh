#!/bin/sh
# As first_frame.sh, but in a new detached Rex session, as review-agy-1 S7 ran it.
# Usage: sh scratch/look/first_frame_session.sh [runs] [wait-seconds]
runs=${1:-5}
wait=${2:-4}
root=/Users/xein/dev/vallow.nvim/tests/fixture-health
here=$(cd "$(dirname "$0")/../.." && pwd)
i=0
while [ "$i" -lt "$runs" ]; do
  i=$((i + 1))
  state=$(mktemp -d /tmp/vallow-s7.XXXXXX)
  name="look-s7-$i-$$"
  rex new "$name" -c "$root" --env VALLOW_STATE="$state" --env VALLOW_CONFIG=/nonexistent/config.json \
    -- node "$here/src/main.ts" > /dev/null
  sleep "$wait"
  rex capture -s "$name" --trim > "$state/screen.txt"
  rex kill "$name" > /dev/null
  printf 'run %s: %s | %s | %s\n' "$i" "$(grep -m1 '│▌' "$state/screen.txt" | tr -s ' ')" \
    "$(grep '╭─' "$state/screen.txt" | sed -n 2p | tr -s '─ ')" "$state/screen.txt"
done
