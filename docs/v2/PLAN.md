# Vallow v2 plan

Vallow v2 rewrites the Go app in TypeScript on vercel-labs `tui`, the stack
rex-pack moved to. The model is Vim to Neovim: keep what users already know
(the panels and keys), then move the logic into a headless core. The TUI, a
CLI, an agent skill and Neovim then all become clients of that core.

Features, their sources and their checks are in `docs/v2/ROADMAP.md`.

Decisions, 2026-12-20:

| Question | Decision |
| --- | --- |
| Engine | fallow behind an `Engine` interface. Vallow owns the finding shape. An engine of our own can replace one check at a time later. |
| Repo | Rewrite inside `xeind/vallow`. Tag the Go version `go-v1` first (needs approval), as rex-pack kept its Go code at `f133291`. |
| Stack | `tui@0.5.2` on Node 24. Ships on Node (option A in PROBES.md): Shiki and tree-sitter do not build native yet. Keep code native-clean; `scriptc@0.5.2` stays pinned for a later retry. |
| vallow.nvim | Becomes a thin client of the session API in Wave 2. |
| Team | Separate pi or Claude sessions in Rex panes. Each owns the files listed below. |

## Architecture

```text
            ┌──────────── clients ─────────────┐
 TUI (tui)   vallow session CLI   skill (agents)   vallow.nvim   tui/agent MCP
            └───────────────┬──────────────────┘
                    session API (unix socket, JSON)
                            │
                 core: Session state + reducer
                            │
                 Engine interface ── fallow adapter (now)
                                  └─ own checks (Wave 3, optional)
```

The core is the only place that changes state. The TUI reads the state and
sends actions, like every other client. The same rule holds in Go v1:
`View()` never changes the model.

## Data shapes (core owns them; changes go through REQUESTS.md)

The source of truth is `src/core/types.ts`. In short:

- `Finding` is a union on `type`: `dead-code`, `clone`, `complexity`,
  `hotspot`, `target`. Each has `id`, `engine`, `rule` and `at`, plus its
  own fields. `panelOf()` maps a finding to the Dead Code, Dupes or Health
  panel.
- `id` comes from `findingId()` in `src/core/id.ts`: a hash of the engine,
  the rule, the path and the symbol, without line numbers where a symbol
  exists. A finding keeps its id when you edit above it, so notes stay on it.
- `Engine.run(root, { args, signal })` returns a `RunResult`: the engine
  version, the time, the findings and the health score.
- `Session` holds the run state, the last result, the first run's ids
  (the baseline for "fixed"), notes and focus. Only `reduce()` in
  `src/core/session.ts` changes it; `fixedIds()` lists what was fixed.
- Not built yet, added when a session needs them: agent marks
  (agent-api), `suppress` and `explain` on the engine (engine).

## Layout and file ownership

Only the owner edits a directory. Anyone who needs a change elsewhere writes
one line in `docs/v2/REQUESTS.md`: `[from → owner] file:line: change. Why: …`.

| Path | Owner |
| --- | --- |
| `package.json`, `package-lock.json`, `tsconfig.json`, `.agents/verify.sh`, `scripts/` | core |
| `src/core/` (types, ids, session reducer, store) | core |
| `src/analysis/` (dupe ancestry; later, our own checks) | core |
| `src/engines/` (fallow adapter, fixtures) | engine |
| `src/ui/draw/`, `src/ui/app.ts`, `src/main.ts` | ui |
| `src/ui/motion/` (from the UX upgrade on, see UX-PLAN.md) | motion |
| `src/ui/theme/` (from the UX upgrade on) | look |
| `docs/v2/ux/review-*.md` (reads code, never edits it) | review |
| `src/ui/state.ts` (ViewState), `src/ui/commands.ts`, `src/ui/keys.ts`, `src/ui/flows/`, `src/config/` | ux |
| `src/session/` (socket server and client), `src/cli/`, `skills/vallow-review/` | agent-api |
| `README.md`, `docs/` | whoever ships the feature, one section each |
| Go code (`main.go`, `internal/`, `go.*`) | nobody until v2 reaches parity; core deletes it at release |
| `~/dev/vallow.nvim` | nvim (Wave 2) |

**core** is the coordinating session that wrote this plan. New npm
dependencies are a request to core: one line naming the package, the
exact version and why.

### The ui ↔ ux contract

- ux owns `src/ui/state.ts`: `ViewState` (focused panel, selection per
  panel, scroll, filter text, open overlay, toasts) and `initialView()`.
  ux writes it first and posts `[ux → ui] state.ts ready` in REQUESTS.md.
- ux owns `src/ui/commands.ts`: `commands: Command[]`, where
  `Command = { id, keys, label, group, enabled(ctx), run(ctx) }` and
  `ctx = { store, view, setView, engine, app }`. Help and footer hints are
  built from this table, not written by hand (Hunk's method).
- ui's `app.ts` owns the `runApp` loop: it calls `view(frame, store.get(),
  viewState)` to draw and `handleKey(key, ctx)` from ux to act. Views read
  state and never change it.
- Until `state.ts` lands, ui draws against a local stub of the same name
  and swaps it for the real one.

## Worktrees (from 2026-12-20)

Each code session works in its own git worktree, so one session's
half-done edit never fails another's checks.

| Session | Worktree | Branch |
| --- | --- | --- |
| core, review | `~/dev/vallow` | `main` |
| audit (fixes from the 2026-12-22 audit) | `~/dev/vallow-audit` | `fix/audit-data-safety` |
| engine, motion, look, agent-api, ux, ui | closed (work merged; branch kept, worktree removed) | `v2/<name>` |

From 2026-12-22 the team restarted with one core session on Opus 5.6.
Core opens a worker worktree only for work that needs one.

- Edit only inside your worktree. `node_modules` is a link to the main
  checkout's; dependencies are still a request to core.
- `docs/v2/REQUESTS.md` is read and written at its main path,
  `/Users/xein/dev/vallow/docs/v2/REQUESTS.md`, never in a worktree.
- To land work: `sh .agents/verify.sh` passes in your worktree, write
  `/tmp/vallow-commit-<name>.txt` (paths, blank line, message), and post
  `[<name> → core] ready to merge`. Stop editing until core answers.
- core commits it on your branch, merges the branch into `main`
  (`git merge --no-ff`), runs verify on `main`, then merges `main` back
  into your branch so you have everyone's work. The user approved these
  merges in advance; core reports each one.
- Sessions make no git writes themselves.

## Waves

### Wave 0: core, one session, before any parallel work

1. Tag `go-v1` (needs approval). Scaffold `package.json`, `tsconfig.json` and
   `.agents/verify.sh` (`tsc`, `node --test`, `tui check`).
   Verify: `sh .agents/verify.sh` passes on an empty app that draws one line.
2. Run four probes in `scratch/probes/`, each a file under 60 lines. Build
   each one native and run it in a Rex pane:
   - Editor hand-off: restore the terminal, `spawnSync($EDITOR, [file:+line])`
     with `stdio: "inherit"`, take the terminal back, redraw.
   - Running `fallow --format json` through `child_process` in the binary.
   - `web-tree-sitter` WASM in the binary, for dupe ancestry.
   - Shiki with its JavaScript regex engine, for the code preview.

   Write a pass, a fail or a workaround for each in `docs/v2/PROBES.md`.
   A failed probe changes the plan before Wave 1, not during it.
   **Done 2026-12-20:** fallow and the editor hand-off pass native;
   tree-sitter and Shiki pass on Node only. Shipping on Node vs native
   needs a decision (PROBES.md, "What this means").
3. Write the data shapes above in `src/core/types.ts`. Add the session
   reducer and `findingId()` with tests.
4. Port `internal/fallow/runner.go` and `types.go` to `src/engines/fallow.ts`,
   with the Go parse tests' fixtures. Verify: the same counts as Go v1 on
   `~/dev/vallow.nvim/tests/fixture`.
   **Done 2026-12-20:** 12 tests; counts match Go v1 on both reports
   (`go run ./scratch/compare_go <report>`). v2 reads every array under
   `check`, so it also shows `deprecated_exports_in_use` and
   `package_cycles`, which Go v1's fixed list misses.

Exit: verify passes, PROBES.md has four answers, and the fallow adapter
returns `Finding[]`.

### Wave 1: four parallel sessions

- **ui** draws parity with Go v1: three area panels, the detail with stats,
  the code preview, the nightingale theme and the help overlay. Snapshot
  tests with `createTestApp` at 80×24 and 200×60. Copy layout and theme
  patterns from `~/dev/rex-pack/ui/src` (`draw.ts`, `theme.ts`, `column.ts`).
- **ux** builds one command table in Hunk's style: each command has an id,
  its keys, a label, an enabled check and a run function. Help and footer
  hints come from that table. Then filter, the action menu, suppress, the
  editor hand-off and copy. Then the Go backlog: watch mode, undo-suppress,
  and a config file with user keybindings.
- **agent-api** builds the session socket and the `vallow session` commands:
  `list`, `get`, `findings --json`, `navigate --finding|--file --line`,
  `note add|list|rm`, `mark add|clear`, `rerun`, `suppress`. Then
  `skills/vallow-review/SKILL.md` as a pointer, with the text printed by
  `vallow skill show` (Hunk's method, so the skill matches the binary). Then
  `tui/agent` wiring so an agent can snapshot and act on the screen.
- **engine** covers every fallow command Vallow shows: dead-code, dupes,
  health, flags, audit `--base`, explain and trace. It also keeps the
  adapter current with fallow's `docs/output-schema.json`; fallow 3.33.1 is
  installed. It warns below the lowest supported fallow version.

### Wave 2: after Wave 1 parity

- **motion** adds a run-in-progress wave and a per-row settle (✓ or ✗ with
  its time), as pi-tatui draws tool rows. It adds a count-up for "N fixed"
  after a re-run and panel reveals. Use `createSpring` and `createTransition`;
  draw only while something moves (no fixed `fps`). Sources:
  `~/dev/pi-tatui/tui-bridge/`, `~/dev/rex-pack/ui/src/loaders.ts`,
  `waves.ts` and `motion`.
- **nvim** reduces vallow.nvim to a client: connect to the running session,
  load findings into quickfix and diagnostics, jump to the focus, add notes.
  Delete the Lua runner and panel only after the client covers them.
- **release**: native build script (copy `rex-pack/ui/scripts/build_native.sh`),
  then the README and the install path. Delete the Go code (needs approval).

### Wave 3: own engine, a spike, not a commitment

Pick one check that needs no whole-project module graph. Duplicate blocks
are a good first choice: token-based clone detection works one file at a
time. Build it as a second `Engine` and compare its results with fallow on
the same fixture. Leave dead-code detection to fallow: it needs module
resolution, framework entry points and plugins, which is most of fallow's
work.

## Known scriptc traps (from rex-pack/docs/REQUESTS.md)

- Never `execFile(process.execPath, …)`. In a native binary it is the binary
  itself; rex-pack started about 120 copies of itself in 4 seconds.
- No `Proxy` over arrays, no `[any, any]` destructuring from a ternary, no
  `await import(url)` with a computed path, and no `ArrayLike<T>` parameters.
- Parsed JSON must be checked by hand. Native code checks `as T` casts at run
  time and throws where Node does not. Run `tui check` after each change.
- `tui`'s own sources fail under `noUncheckedIndexedAccess`; the build
  script stages a tsconfig without that option.
- Read files by path at run time, not by `import.meta.url`. The binary
  keeps the build-time path.

## Rules for every session

- Read this file and `docs/v2/REQUESTS.md` first. Edit only your paths.
- Run `sh .agents/verify.sh` before you end a turn that changed code.
- No git writes without approval. Propose the commit (`area: imperative
  summary`) and wait.
- Label claims measured, inferred or guess.
