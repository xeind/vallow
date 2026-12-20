#!/bin/sh
# Runs probe_leak.ts in new detached Rex sessions and prints each result.
# Usage: sh scratch/look/probe_leak.sh [runs]
runs=${1:-10}
here=$(cd "$(dirname "$0")/../.." && pwd)
i=0
while [ "$i" -lt "$runs" ]; do
  i=$((i + 1))
  out=$(mktemp /tmp/probe-leak.XXXXXX)
  name="look-probe-$i-$$"
  rex new "$name" -c "$here" -- node "$here/scratch/look/probe_leak.ts" "$out" > /dev/null
  sleep 2
  rex kill "$name" > /dev/null 2>&1
  printf 'run %s: %s\n' "$i" "$(cat "$out")"
done
