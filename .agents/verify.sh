#!/bin/sh
# Checks for vallow: typecheck, the build npm pack ships, the colour rule
# and the tests. The Go version is at tag go-v1.
set -e
cd "$(dirname "$0")/.."

echo "== tsc (v2)"
./node_modules/.bin/tsc -p .

echo "== build (v2, what npm pack ships)"
npm run -s build

echo "== colours only in src/ui/theme (v2)"
status=0
git grep --untracked -nE '#[0-9a-fA-F]{6}([^0-9a-zA-Z_]|$)' -- src ':!src/ui/theme' ':!**/testdata/**' ':!*.test.ts' || status=$?
case $status in
  0) echo "hex colour outside src/ui/theme: read it from a theme role"; exit 1 ;;
  1) ;;
  *) echo "the colour search failed: git grep exit $status"; exit 1 ;;
esac

echo "== node --test (v2)"
node --test 'src/**/*.test.ts'

echo "verify passed"
