#!/bin/sh
# Checks for vallow. Go v1 and the TypeScript v2 live side by side until
# v2 reaches parity (docs/v2/PLAN.md); both must pass.
set -e
cd "$(dirname "$0")/.."

echo "== go vet + test (v1)"
go vet ./...
go test ./...

echo "== tsc (v2)"
./node_modules/.bin/tsc -p .

echo "== node --test (v2)"
if ls src/*.test.ts src/**/*.test.ts >/dev/null 2>&1; then
  node --test 'src/**/*.test.ts'
else
  echo "no tests yet"
fi

echo "verify passed"
