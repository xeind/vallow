#!/bin/sh
# Land one session's work: commit its listed paths on v2/<name> in its
# worktree, merge the branch into main, and run verify on main.
# Commit file format (/tmp/vallow-commit-<name>.txt): paths, one blank
# line, then the commit message. Stops at the first failing step and
# keeps the commit file so nothing is lost.
# Usage: scripts/merge_session.sh <name>
set -eu

name=$1
main=$(cd "$(dirname "$0")/.." && pwd)
work=$main-$name
file=/tmp/vallow-commit-$name.txt
[ -f "$file" ] || { echo "$name: no $file"; exit 1; }

paths=$(awk 'NF == 0 { exit } { print }' "$file" | tr '\n' ' ')
awk 'body { print } NF == 0 && !body { body = 1 }' "$file" >"/tmp/vallow-msg-$name.txt"
for p in $paths; do
  [ -e "$work/$p" ] || (cd "$work" && git ls-files --deleted --error-unmatch -- "$p" >/dev/null 2>&1) ||
    { echo "$name: path '$p' does not exist; fix the commit file"; exit 1; }
done
[ -s "/tmp/vallow-msg-$name.txt" ] || { echo "$name: no commit message"; exit 1; }

cd "$work"
git merge -q --no-edit main
./.agents/verify.sh >"/tmp/vallow-verify-$name.txt" 2>&1 ||
  { echo "$name: verify failed in $work"; grep -E 'error TS|^✖' "/tmp/vallow-verify-$name.txt" | head -5; exit 1; }
# shellcheck disable=SC2086 # paths are split on purpose
git add $paths
git commit -q -F "/tmp/vallow-msg-$name.txt"
echo "$name: $(git log --oneline -1 | cut -c1-72); left uncommitted: $(git status --short | wc -l | tr -d ' ')"

cd "$main"
git merge -q --no-ff --no-edit "v2/$name"
./.agents/verify.sh >/tmp/vallow-verify-main.txt 2>&1 ||
  { echo "main: verify failed after merging $name"; grep -E 'error TS|^✖' /tmp/vallow-verify-main.txt | head -5; exit 1; }
echo "main: merged $(git log --oneline -1 | cut -c1-9), verify passed"
rm -f "$file"
