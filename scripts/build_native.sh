#!/bin/sh
# Compile a TypeScript entry to one native executable with scriptc.
#
# scriptc typechecks tui's own sources with the project tsconfig, and those
# sources fail under noUncheckedIndexedAccess. The build therefore runs in a
# staged copy whose tsconfig leaves that one option off (same method as
# rex-pack/ui/scripts/build_native.sh).
#
# Usage: scripts/build_native.sh [entry] [output]
#   default: src/main.ts dist/vallow

set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
entry=${1:-src/main.ts}
out=${2:-dist/vallow}
case $out in /*) ;; *) out=$root/$out ;; esac
stage=$root/dist/stage

rm -rf "$stage"
mkdir -p "$stage" "$(dirname "$out")"
cp -R "$root/src" "$root/package.json" "$stage/"
[ -d "$root/scratch" ] && cp -R "$root/scratch" "$stage/"
ln -s "$root/node_modules" "$stage/node_modules"
grep -v noUncheckedIndexedAccess "$root/tsconfig.json" >"$stage/tsconfig.json"
find "$stage/src" -name '*.test.ts' -delete

cd "$stage"
"$root/node_modules/.bin/tui" check "$entry" --no-tsc
"$root/node_modules/.bin/tui" build "$entry" -o "$out"
cd "$root"
rm -rf "$stage"
ls -l "$out"
