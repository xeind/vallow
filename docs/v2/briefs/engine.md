# Brief: engine session (Wave 1)

You are the **engine** session of Vallow v2. Read first, in order:
`docs/v2/PLAN.md`, `docs/v2/REQUESTS.md`, then
`~/.agents/skills/engineering/SKILL.md`.

## You own

`src/engines/`. Edit nothing else; new `Finding` types or `Engine` methods
are a request to core with the exact shape.

## Goal

Vallow v2 covers what fallow can tell a user, not only the combined report
Go v1 read.

1. Version check: read `fallow --version`, warn below the lowest version
   the parser supports (find it from fallow's `docs/output-schema.json` and
   CHANGELOG; installed is 3.33.1).
2. `suppress(finding)`: the edit that inserts the fallow-ignore comment
   (Go v1 `internal/ui/model.go` has the current logic; fallow's `actions`
   carry the comment text). Return the edit; ux applies it.
3. `explain(rule)` from `fallow explain <rule>`, cached per rule.
4. Audit mode: `fallow audit --base <ref>`; mark findings a branch
   introduced (vallow.nvim `lua/vallow/runner.lua` has a working version).
5. Flags, trace and inspect, as vallow.nvim does them: read
   `~/dev/vallow.nvim/lua/vallow/runner.lua`, `trace.lua`, `inspect.lua`,
   `docs/FALLOW_API.md`. Propose the Finding shapes to core before coding.

## Finish condition

`sh .agents/verify.sh` passes, with a saved JSON fixture per fallow command
in `src/engines/testdata/` and a test for each. Live runs against
`~/dev/vallow.nvim/tests/fixture` and `tests/fixture-health` give the
counts you state in the commit body.

## Rules

No git writes: propose the commit (only your paths, `engine: …` subject)
and wait for approval in this pane. Label claims measured, inferred or
guess.
