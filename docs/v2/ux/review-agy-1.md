# Review agy-1

Build: `main` at `c13b41c` (`vallow` on PATH -> `dist/js/main.js`, fallow 3.33.1).
Tested in detached Rex sessions (`review-agy-1`, `review-agy-2`, closed after the pass) with isolated `VALLOW_STATE`, `VALLOW_CONFIG` (missing), and `VALLOW_SESSION_DIR` under `/tmp/vallow-review-agy`.
Projects: `/Users/xein/dev/vallow.nvim/tests/fixture-health` (read-only) and a `/tmp` copy of `/Users/xein/dev/pi-tatui`.
Code reviewed: `src/core/`, `src/session/`, `src/ui/commands.ts`, `src/ui/state.ts`, `src/ui/app.ts`, `src/cli/index.ts`.

Ratings: **blocks a task**, **slows**, **polish**. Every claim is marked **measured** or **inferred**.

## Summary

The wiring from `5d28942` landed cleanly: `?`, `:`, `T`, `2` + `space` + `c`, first-run hints, `state.json` persistence, and `vallow session` (`list`, `findings --json`, `navigate`, `note add`) all work on both `fixture-health` and `pi-tatui`.

Three issues still block a task:
1. Deferring synchronous commands to a microtask causes burst-typed `:…` or `/…` input to execute normal-mode commands—in our live test, `:dupes` suppressed a source file and launched `pi`.
2. Delegating from a pane smaller than 120×30 passes `REX_BLOCK` to `rex run -s` (which expects a session ID).
3. `vallow session rerun --delegation` on a degraded run returns `ok: true` with `fixed none` while silently leaving the delegation open.

---

## Blocks a task

### B1. Synchronous commands run in a microtask, so burst-typed `:…` or `/…` triggers normal-mode actions (`s`, `p`, `q`) · **measured**

- **Where:** `src/ui/commands.ts:681-684`
- **Steps:** Start `vallow` on a `/tmp` copy of `pi-tatui`. Send `:dupes` in one input burst (`rex send -s review-agy-2 ':dupes'`), as happens with fast typing, SSH/mux chunking, or scripted input.
- **Observed (measured):**
  - `1 Dead Code` dropped from `1 of 164` to `1 of 163`.
  - `git status` showed `compact-tool-rows/chat-animation/session.ts` modified with a suppression comment (`undo suppress u` appeared in the palette).
  - `rex block list` showed a new live `pi: vallow` pane (`d2f4a0`) spawned beside Vallow.
  - The command palette then opened with an empty query (`› ▏`) listing all 28 commands.
- **Cause (measured from code):** `runCommand()` wraps `cmd.run(ctx)` in `Promise.resolve().then(...)`. When `tui` decodes multiple keys from one stdin chunk, `:` schedules `palette.open` as a microtask, so `d`, `u`, `p`, `e`, `s` all run synchronously while `mode` is still `"normal"`. `p` delegates to `pi`; `s` suppresses the selected file. The same applies to `/` (`filter.open`): `/quit` or `/sort` in one chunk quits Vallow or suppresses a file.
- **Expected:** Run `cmd.run(ctx)` synchronously inside `try { const r = cmd.run(ctx); ... }`, wrapping only the return value in `Promise.resolve(r).catch(...)`. Mode switches take effect before the next key in the chunk is dispatched.

### B2. Delegating from a terminal smaller than 120×30 passes `REX_BLOCK` to `rex run -s` · **inferred** (flag semantics **measured**)

- **Where:** `src/session/delegate.ts:95,146`
- **Steps:** Open `vallow` in an 80×24 Rex pane (where `placement(size)` returns `"window"`) and press `p` or run `vallow session delegate`.
- **Observed:**
  - `src/session/delegate.ts:146` reads `const anchor = env["REX_BLOCK"]`.
  - `src/session/delegate.ts:95` builds `["rex", "run", "-s", anchor, ...]` when `where === "window"`.
  - `rex run --help` (**measured**): `-s, --session SESSION  use session SESSION` (blocks use `-b, --block`).
- **Expected:** Pass `env["REX_SESSION"]` to `-s` (or omit `-s` to target the current session) when opening a new Rex window.

### B3. `vallow session rerun --delegation` on a degraded run returns `ok: true` with `fixed none` while leaving the delegation unsettled · **inferred** (degraded state on `fixture-health` **measured**)

- **Where:** `src/session/server.ts:251-265`, `src/core/session.ts:81-91`
- **Steps:** Run `vallow` on a project with a degrading diagnostic (e.g., `fixture-health`, which **measured** shows `⚠ 1 warning: analysis incomplete` for missing `node_modules`, or a project with a syntax error). Delegate a finding, then run `vallow session rerun <id> --delegation d-1`.
- **Observed (inferred from code):**
  - `server.ts:261` dispatches `delegation-settled`.
  - `session.ts:83` sees `isDegraded(s.result)` and returns `s` unchanged, leaving `d.outcome` `undefined`.
  - `server.ts:263-265` falls back to `{ at: 0, fixed: [], remaining: d.findingIds }` and returns `{ ok: true, text: "d-1: fixed none; remaining ..." }`.
- **Expected:** Check `isDegraded(store.get().result)` after the rerun and return `{ ok: false, error: "analysis incomplete; d-1 stays open" }` (matching line 260 for failed runs) so the agent knows why the delegation did not settle.

---

## Slows

### S1. `ctrl+c` does not quit Vallow in `palette`, `themes`, `filter`, or `menu` mode · **measured**

- **Where:** `src/ui/commands.ts:579`, `src/ui/commands.ts:716-718`
- **Steps:** On `fixture-health`, press `:` to open the command palette, then press `ctrl+c` (`rex send-key -s review-agy-1 ctrl+c`).
- **Observed (measured):** The screen stayed on `commands   ↵  run   esc  close`. `app.quit` only lists `modes: ["normal", "help"]`, and `dispatchKey` swallows unmatched keys in modal modes.
- **Expected:** `ctrl+c` quits Vallow from every mode.

### S2. Pressing `]` to scroll the preview leaves `]…` stuck in the mode badge when notes exist, and hijacks a following `n` · **measured**

- **Where:** `src/ui/commands.ts:703-707`, `src/ui/draw/view.ts:171`
- **Steps:** On `fixture-health`, run `vallow session note add --finding 1c756c2c --body "High cognitive complexity (35): split into helpers"`. Press `]` to scroll the code preview down.
- **Observed (measured):** Preview scrolled (`complex.ts +8`), and the status line showed:
  ```text
    ]…   j  down   ↵  open   ⇥  next panel   /  filter   ?  help   b  back to my place   a  actions   r  refresh   q  quit
  ```
  Pressing `n` next runs `] n` (`note.next`) instead of toggling agent notes.
- **Expected:** Separate the preview-scroll keys from the `]n` / `[n` note-jump prefix, or clear `keyPrefix` so scrolling the preview does not leave a pending chord active.

### S3. Theme picked with `T` is overridden by `config.json` on restart, and `keepTheme` races async theme loading · **inferred**

- **Where:** `src/ui/commands.ts:427,440-446`, `src/ui/app.ts:323-329,346`
- **Steps:** Set `"theme": "nightingale"` in `~/.config/vallow/config.json`, open `vallow`, press `T`, pick another theme, press `enter`, quit, and restart.
- **Observed (inferred from code):** `keepTheme` saves to `state.json`, but `app.ts:346` loads `config.theme ?? loadState(path).theme ?? DEFAULT_THEME`, so `config.theme` silently wins on the next launch. Separately, `themeControl.set()` loads themes asynchronously while `keepTheme` reads `ctx.themes.current()` synchronously; pressing `j` then `enter` before the load resolves saves the previous theme.
- **Expected:** Save `names[ctx.view.themePicker.index]` in `keepTheme`, and warn when `config.json` pins `theme` (or let the user's explicit `T` choice take precedence).

### S4. Mouse-wheel scrolling in the code preview has no bounds clamping · **inferred**

- **Where:** `src/ui/app.ts:254`
- **Steps:** Scroll the mouse wheel up repeatedly over the code preview past line 1, then scroll down.
- **Observed (inferred from code):** `app.ts:254` sets `previewScroll: current.previewScroll + d` with no clamp, unlike keyboard `scrollPreview` (`src/ui/commands.ts:201-208`). Scrolling past line 1 or EOF builds up dead scroll debt.
- **Expected:** Clamp mouse-wheel `previewScroll` to `[1 - base, lineCount - base]`.

### S5. A degraded re-run drops agent marks on findings that temporarily vanished · **inferred**

- **Where:** `src/core/session.ts:42`
- **Steps:** Add marks via `vallow session mark add`, introduce a temporary syntax error in a file, and re-run fallow.
- **Observed (inferred from code):** `run-finished` runs `marks: s.marks.filter((m) => live.has(m.findingId))` unconditionally, even though `baseline` (line 45) and `delegation-settled` (line 83) guard against `isDegraded(a.result)`.
- **Expected:** Preserve existing marks when `isDegraded(a.result)` is true.

### S6. `src/session/agent.ts` duplicates the command policy instead of reading `Command.agent` · **inferred**

- **Where:** `src/session/agent.ts:10-92`, `src/ui/commands.ts:87`
- **Observed (inferred from code):** Commit `6db3202` added `agent: "safe" | { refused: string }` to every `Command` in `commands.ts`, but `agentPolicy()` in `agent.ts:87` still checks its own hardcoded `AGENT_SAFE_COMMANDS` array.
- **Expected:** Read `c.agent === "safe"` in `agentPolicy()` and remove the duplicate lists in `agent.ts`.

### S7. Initial capture on fresh `fixture-health` showed `2 Dupes` focused before any key was sent · **measured** (cause **inferred**)

- **Where:** `src/ui/theme/terminal.ts:62-95` (suspected)
- **Steps:** Launch `rex new review-agy-1 ... -- vallow` on `fixture-health` with an empty `VALLOW_STATE` and missing `VALLOW_CONFIG`, then run `rex capture -s review-agy-1 --trim`.
- **Observed (measured):** The first capture showed `2 Dupes` focused (`clone-one.ts:1` in Detail, `1 of 1` on Dupes) and `1 Dead Code` on group 1 (`circular dependencies`, `1 a.ts`). After sending `?`, the screen showed `1 Dead Code` focused on group 0 (`unused exports`, `useA`).
- **Expected:** A fresh start without prior project state opens on `1 Dead Code`, group 0, consistently. Check whether late OSC/DA1 replies from `probeAtStart()` or `createPaletteWatcher()` leak into `tui` as keystrokes.

---

## Polish

### P1. `README.md` says agent notes start hidden, but they start shown · **measured**

- **Where:** `README.md:97`, `src/ui/state.ts:89`
- **Steps:** Run `vallow session note add --finding 1c756c2c --body "..."` on `fixture-health` without pressing `n`.
- **Observed (measured):** The note appeared immediately in the Notes column and `◆1` appeared on the `classify` row; `?` help listed `n  hide agent notes`. `README.md:97` states: "Agent notes start hidden; press `n` to show them."
- **Expected:** Update `README.md` to match `agentNotesShown: true` (or change the default to `false`).

### P2. Piping `vallow session findings --json` to `head` prints an unhandled `EPIPE` stack trace · **measured**

- **Where:** `src/cli/index.ts:18`
- **Steps:** Run `vallow session findings --json | head -n 40` against a live `pi-tatui` session.
- **Observed (measured):** Node exited with an uncaught `Error: write EPIPE` stack trace on stderr.
- **Expected:** Handle `EPIPE` on `process.stdout` and exit 0.

### P3. Removing a root note leaves its replies orphaned · **inferred**

- **Where:** `src/core/session.ts:71`
- **Observed (inferred from code):** `note-removed` filters only `n.id !== a.noteId`, leaving replies with a dangling `replyTo`.
- **Expected:** Cascade-remove replies (or clear `replyTo`) when a root note is removed.

### P4. Audit mode group chips still count all findings instead of the filtered list · **inferred**

- **Where:** `src/ui/draw/list.ts:20-23`
- **Observed (inferred from code):** `chips()` reads `groupsOf(session, panel)` and `groupSummary(g)` without filtering by `view.introducedOnly`, so chip counts disagree with `rowsOf()` in `--base` branch reviews (carryover S3 from `review-2.md`).
- **Expected:** Filter chip counts by `introducedOnly` when an audit summary is active.
