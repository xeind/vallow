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

echo "== build (v2, what npm pack ships)"
npm run -s build

echo "== colours only in src/ui/theme (v2)"
if rg -n '#[0-9a-fA-F]{6}\b' src --glob '!src/ui/theme/**' --glob '!**/testdata/**' --glob '!**/*.test.ts'; then
  echo "hex colour outside src/ui/theme: read it from a theme role"
  exit 1
fi

echo "== node --test (v2)"
node --test 'src/**/*.test.ts'

echo "verify passed"
