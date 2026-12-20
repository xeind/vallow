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
node --test 'src/**/*.test.ts'

echo "verify passed"
