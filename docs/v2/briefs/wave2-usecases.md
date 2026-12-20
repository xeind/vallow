# Brief: three use cases (Wave 2)

Chosen 2026-12-20, built in this order. Each section names its owners and
the check that proves it. Rules as in PLAN.md: own paths only, requests in
REQUESTS.md, no git writes, verify before you end a turn.

## 1. Branch review: "what did my branch add?"

`vallow --base main` runs `fallow audit` instead of the combined report;
`vallow --base` with no ref lets fallow find the merge base.

- **engine:** `audit()` returns a `RunResult` with `audit: AuditSummary`
  set (core added `RunResult.audit` in src/core/types.ts: base, verdict,
  changedFiles, introduced). Drop `AuditResult` or make it an alias.
- **ui:** `src/main.ts` reads `--base [ref]` and runs audit. Header shows
  `vs main · ✗ fail · 7 introduced · 12 files` coloured by verdict.
  Introduced findings get a `+` marker; inherited ones draw dim.
- **ux:** `i` toggles "introduced only" (default on in audit mode). `d` on a
  finding opens `hunk diff <base> -- <file>` in a Rex split beside Vallow
  (`rex split -b $REX_BLOCK --split=right -- hunk diff …`), else `git diff`
  in `$PAGER` outside Rex. Commands go in the table, so help shows them.
- **Check:** on `~/dev/vallow.nvim/tests/fixture-health` with
  `--base b9ebb20~1` the header says fail and 7 introduced (engine's
  measured numbers); a 200×60 snapshot; `d` tested by the command it builds.

## 2. Hand a finding to pi; Vallow proves the fix

- **agent-api:** `delegate(findingId)` opens pi in a Rex split beside Vallow:
  `pi --model claude-bridge/claude-sonnet-5-5 "<prompt>"`, where the prompt
  names the finding (rule, path:line, symbol, fallow's suggested action),
  the session id, and says: use `vallow skill show`, leave a note with what
  you changed, then run `vallow session rerun`. Outside Rex, print the
  prompt and copy it instead. Session state for this (which findings are
  delegated, to which pane, since when) is a request to core with the shape.
- **ux:** `p` on a finding delegates it; `P` delegates every selected or
  filtered finding as one prompt.
- **ui:** a delegated row shows a small wave and `pi` while the agent works.
  After the agent's rerun: gone → the row settles to ✓ and fades out (the
  settle animation from ROADMAP.md); still there → ✗ and the row stays,
  with the agent's note in the detail.
- **Check:** a test with a fake agent (a script that edits the fixture and
  calls `vallow session rerun`) drives one finding from delegated to fixed;
  then one live run with pi on fixture-health, read with `rex capture`.

## 3. Compare duplicate copies side by side

- **core (done):** `cloneDiff(root, a, b): Promise<DiffRow[]>` and
  `diffLines()` in `src/analysis/clone_diff.ts`. Rows are same, changed,
  left or right, each side with its own line numbers. Measured on
  fixture-health: clone-one vs clone-two differ in one line, the name.
- **ui:** on a clone, the preview can switch to a split diff of two
  instances: same lines dim, changed lines tinted with the differing words
  emphasised, Hunk's look (`~/dev/rex-pack/research/01-hunk.md`). Header:
  `clone-one.ts:1 ↔ clone-two.ts:1 · 1 line differs`.
- **ux:** `c` toggles code / compare on a clone; `,` and `.` pick which two
  instances are compared.
- **Check:** a 200×60 snapshot of the compare view on fixture-health.
