# Handoff: engine session (src/engines/ only)

## Finished (committed unless noted)
- Wave 1: version floor 3.3.0, suppress, explain, audit, flags, trace,
  inspect. One parser per fallow command, saved 3.33.1 fixture in
  src/engines/testdata/, a test each. Live tests skip without
  ../vallow.nvim.
- B3 diagnostics on RunResult (f3a2f95).
- Fix preview, merged 4a872a7: src/engines/fix.ts, `fixPreview(root,
  {signal?, findings?})`, 4 dry-run fixtures, 9 tests. ux writes
  `FileEdit.after` itself; no fixApply.
- Review-2 S7, S9 (uncommitted, /tmp/vallow-commit-engine.txt): cycle
  from `files`, class member rule and `Parent.member` symbol, location
  from `imported_from`. Fixture members-unlisted-3.33.1.json, 2 tests.

- ignore(root, finding, scope) (uncommitted, /tmp/vallow-commit-engine.txt): src/engines/ignore.ts, 10 tests; ux writes edit.after. Not handled: fallow.toml or package.json "fallow" config; glob characters in paths are not escaped.

## In progress
- Nothing. Stop editing until core answers the merge request.

## Next steps
1. After core merges, read REQUESTS.md for ux's use of fixPreview and
   any change it asks for.
2. Idea, not asked for: `line` for remove_dependency (find the
   `"pkg"` line in package.json), if ux wants to jump there.

## Notes
- nvim fixtures lack node_modules, so runs there are "degraded".
- Never run `fallow fix` on real projects; the tests use /tmp copies.
- fallow's own dry run writes `.fallow/` cache in the project; every
  run does.
