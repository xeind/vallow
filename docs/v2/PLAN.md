# Vallow v2 plan

Vallow v2 rewrites the Go app in TypeScript on vercel-labs `tui`, the stack
rex-pack moved to. The model is Vim to Neovim: keep what users already know
(the panels and keys), then move the logic into a headless core. The TUI, a
CLI, an agent skill and Neovim then all become clients of that core.

Decisions, 2026-12-20:

| Question | Decision |
| --- | --- |
| Engine | fallow behind an `Engine` interface. Vallow owns the finding shape. An engine of our own can replace one check at a time later. |
| Repo | Rewrite inside `xeind/vallow`. Tag the Go version `go-v1` first (needs approval), as rex-pack kept its Go code at `f133291`. |
| Stack | `tui@0.5.2` + `scriptc@0.5.2`, Node 24, native binary. Pin both until vercel-labs/tui#254 lands. |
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

## Data shapes (Wave 0 fixes these; later changes go through REQUESTS.md)

```ts
type Category = "dead-code" | "dupes" | "health" | "flags" | string

interface Location { path: string; startLine: number; endLine: number; startCol?: number }

interface Finding {
  id: string            // stable hash of engine + rule + path + symbol + range; survives re-runs
  engine: string        // "fallow"
  rule: string          // engine's issue type, e.g. "unused-export"
  category: Category
  severity: "error" | "warn" | "info"
  message: string
  symbol?: string
  at: Location
  related?: Location[]  // clone group members, trace steps
  fixable?: boolean
}

interface Note {        // Hunk's "comments": user or agent text pinned to a finding or a line
  id: string
  author: "user" | "agent"
  findingId?: string
  at?: Location
  body: string
  createdAt: string
}

interface Session {
  id: string
  root: string
  engine: { name: string; version: string }
  run: { state: "idle" | "running" | "failed"; startedAt?: string; durationMs?: number; error?: string }
  findings: Finding[]
  notes: Note[]
  marks: Location[]     // agent highlights, like `hunk session highlight`
  focus?: { findingId: string }
  fixedThisSession: string[]   // ids that disappeared after a re-run
}

interface Engine {
  name: string
  version(root: string): Promise<string>
  run(root: string, opts: { args: string[]; signal: AbortSignal }): Promise<Finding[]>
  suppress?(f: Finding): Promise<{ path: string; line: number; text: string }>
  explain?(rule: string): Promise<string>
}
```

## Layout and file ownership

Only the owner edits a directory. Anyone who needs a change elsewhere writes
one line in `docs/v2/REQUESTS.md`: `[from → owner] file:line: change. Why: …`.

| Path | Owner |
| --- | --- |
| `package.json`, `tsconfig.json`, `.agents/verify.sh`, `scripts/` | core |
| `src/core/` (types, session reducer, finding ids) | core |
| `src/engines/` (Engine interface, fallow adapter, fixtures) | engine |
| `src/ui/draw/`, `src/ui/theme/`, `src/ui/motion/` | ui |
| `src/ui/commands.ts`, `src/ui/keys.ts`, `src/ui/flows/`, `src/config/` | ux |
| `src/session/` (socket server and client), `src/cli/`, `skills/vallow-review/` | agent-api |
| `src/main.ts`, `src/ui/app.ts` (wiring only) | core |
| `README.md`, `docs/` | whoever ships the feature, one section each |
| Go code (`main.go`, `internal/`, `go.*`) | nobody until v2 reaches parity; core deletes it at release |
| `~/dev/vallow.nvim` | nvim (Wave 2) |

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
