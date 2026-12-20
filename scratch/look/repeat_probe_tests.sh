#!/bin/sh
# Runs the theme tests N times in a row while verify runs in a loop beside
# them as load, and counts failures. Usage: sh scratch/look/repeat_probe_tests.sh [runs]
runs=${1:-30}
cd "$(dirname "$0")/../.." || exit 2
( while :; do sh .agents/verify.sh > /dev/null 2>&1; done ) &
load=$!
trap 'kill $load 2>/dev/null; pkill -P $load 2>/dev/null' EXIT
fail=0
i=0
while [ "$i" -lt "$runs" ]; do
  i=$((i + 1))
  if ! node --test src/ui/theme/themes.test.ts > /tmp/repeat_probe_tests.log 2>&1; then
    fail=$((fail + 1))
    grep '^✖' /tmp/repeat_probe_tests.log | head -3
  fi
done
echo "$runs runs, $fail failed"
