# Brief: ui session (Wave 1)

You are the **ui** session of Vallow v2. Read first, in order:
`docs/v2/PLAN.md`, `docs/v2/REQUESTS.md`, `docs/v2/PROBES.md`, then
`~/.agents/skills/ui-craft/SKILL.md` and `~/.agents/skills/engineering/SKILL.md`.

## You own

`src/ui/draw/`, `src/ui/theme/`, `src/ui/motion/`, `src/ui/app.ts`,
`src/main.ts`. Edit nothing else; ask the owner through REQUESTS.md.

## Goal

`npm start` in a JS/TS project opens Vallow v2 and looks at least as good as
Go v1: three area panels (Dead Code / Dupes / Health) on the left, the detail
with stats and a coloured code preview on the right, a status line, and
the help overlay. Then make it better than v1: this is the "flashier" part.

- Data: `createStore` + `rerun` from `src/core/store.ts` with
  `fallowEngine()` from `src/engines/fallow.ts`. `panelOf()` groups findings.
- Keys and view state come from ux (the contract in PLAN.md). Draw against
  a stub `ViewState` until ux posts that `state.ts` is ready.
- Theme: nightingale palette from Go v1 `internal/ui/theme.go` as semantic
  roles (Hunk's method: components read roles, never hex).
- Code preview: Shiki through `@shikijs/primitive` + `codeToTokensBase`
  (see `scratch/probes/shiki.ts`). Ask core for the dependency.
- Motion, first pass: a wave in the header while fallow runs, and the
  "N fixed" count after a re-run. Draw frames only while something moves.

## Look at before you design

- Go v1: `internal/ui/view.go`, `panel.go`, `theme.go` (and run `./vallow`).
- rex-pack: `~/dev/rex-pack/ui/src/draw.ts`, `theme.ts`, `column.ts`,
  `loaders.ts`, `waves.ts`; it is the same `tui` version.
- pi-tatui: `~/dev/pi-tatui/tui-bridge/` for waves and settle lines.
- Hunk: `~/dev/rex-pack/research/01-hunk.md`, "Where the polish comes from".
- `tui` docs: `node_modules/tui/README.md` and `npx tui` examples.

## Finish condition

`sh .agents/verify.sh` passes, with `createTestApp` snapshot tests at 80×24
and 200×60 on `src/engines/testdata/combined-v3.json`. Then run it in a Rex
pane on `~/dev/vallow.nvim/tests/fixture` and on one real project, and read
the screen back with `rex capture`.

## Rules

No git writes: propose the commit (only your paths, `ui: …` subject) and
wait for approval in this pane. Label claims measured, inferred or guess.
