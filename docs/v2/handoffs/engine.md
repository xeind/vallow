# Handoff: engine session (src/engines/ only)

## Finished (committed unless noted)
- Wave 1: version floor 3.3.0, suppress, explain, audit, flags, trace,
  inspect. One parser per fallow command, saved 3.33.1 fixture in
  src/engines/testdata/, a test each. Live tests skip without
  ../vallow.nvim.
- audit() returns a RunResult with `audit` set; severity read on
  complexity findings (06a3b97).
- B3 (uncommitted, in /tmp/vallow-commit-engine.txt): RunResult.diagnostics
  from workspace_diagnostics (convert.ts diagnostics(), audit.ts), fixture
  degraded-3.33.1.json, 3 tests. verify passes: 235 tests.

## In progress
- Nothing half-written. Fix preview is designed and approved, not coded.

## Next 3 steps
1. fixPreview(root, {signal?}) in src/engines/ (new fix.ts, types in
   types.ts, method on FallowEngine). Shapes from core's OK in REQUESTS.md:
   FixPreview = {plans: FixPlan[]; files: FileEdit[]};
   FixPlan = {findingId?, type, at:{path,line}, name?, status:
   "planned"|"skipped", skipReason?}; FileEdit = {path, before, after}.
2. Make `files`: `fallow fix --dry-run --format json --quiet` for plans
   (fields: type remove_export{path,line,name} | remove_dependency{package,
   file,...} | skipped{path,skip_reason}); copy the project to a temp dir
   without node_modules, .git, .fallow; run `fallow fix --yes` there; read
   back changed files. Never write the real project. Match findingId on
   path+line+name against dead-code findings. Fixtures: scratch copy of
   ~/dev/vallow.nvim/tests/fixture-health (useA: `export function` ->
   `function`; measured). Save dry-run JSON as testdata/fix-dry-run-*.json.
3. Test each plan type; test that the real tree is untouched. Then answer
   core's open question (3): apply is `fallow fix --yes --root <root>`
   run by ux, or add fixApply(root).

## Waiting on
- Core: commit B3 (file above). ui: regenerate snapshots if warnings change
  the headers; ui filters diagnostics on degradesAnalysis.
- Notes: nvim fixtures lack node_modules, so runs there are "degraded".
  Do not run fallow fix on real projects; use /tmp copies.
