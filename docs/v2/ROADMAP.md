# Vallow v2 roadmap

What v2 adds beyond Go v1, where the idea comes from, who builds it and
the check that proves it. PLAN.md has the waves and the file owners; this
file has the features. A session takes a row, states its check, and marks
the row done with the commit.

Sources: Hunk 0.26.0 (`~/dev/rex-pack/research/01-hunk.md`, Hunk README),
pi-tatui (`~/dev/pi-tatui/README.md`), rex-pack (`~/dev/rex-pack/ui/src`).

## Milestones

| Version | Contents |
| --- | --- |
| v2.0-alpha | Go v1 parity on the new stack: panels, detail, preview, every v1 key. Wave 1. |
| v2.0 | Alpha + agent notes and focus over `vallow session`, the skill, motion basics, npm release. |
| v2.1 | Hunk-level polish: themes from editor palettes, mouse, responsive layout, command palette, fix previews. |
| v2.2 | vallow.nvim as a client; our first own check next to fallow. |

## Talk to agents (agent-api, ui for drawing)

| Feature | From | Wave | Check |
| --- | --- | --- | --- |
| `vallow session list/get/findings/navigate/rerun` | Hunk `hunk session *` | 1 | CLI tests against a temp socket |
| Notes on a finding, by user or agent; a badge on the row (`◆2`), the thread in the detail | Hunk inline agent notes | 1–2 | an agent note added from another pane shows in `rex capture` |
| Notes hidden or shown with one key, hidden by default for agent notes | Hunk `a` | 2 | key test |
| Agent focus moves the selection; a toast says so and `b` goes back | Hunk `navigate`, rex-pack `b` | 2 | CLI navigate → ViewState test |
| Agent marks: a line range in the preview, painted in the accent | Hunk `highlight add` | 2 | mark shows in a 200×60 snapshot |
| `vallow skill show` + `skills/vallow-review/SKILL.md` pointer | Hunk skill method | 1 | an agent in a fresh pi session follows it and adds a note |
| `tui/agent` server: an agent snapshots and acts on the screen | rex-pack `mcp__rex_pack` | 2 | `vallow mcp` answers `snapshot` |
| Batch notes from stdin (`note apply`) | Hunk `comment apply` | 2 | test with 20 notes in one call |

## Look (ui)

| Feature | From | Wave | Check |
| --- | --- | --- | --- |
| Semantic theme roles; nightingale first | Hunk tokens, Go v1 theme.go | 1 | no hex outside `src/ui/theme/` (`rg` check in verify) |
| Themes derived from Shiki editor themes, with contrast ≥ 4.5 for text | Hunk derives 65 | 2 | test over every bundled theme |
| Terminal palette theme (OSC 10/11/4), follows light/dark changes | Hunk `terminal` theme | 2 | manual in Rex, light and dark |
| Responsive layout: tight < 100 cols stacks panels, wide ≥ 160 adds a notes column | Hunk buckets | 2 | snapshots at 80, 120, 200 cols |
| Sticky file header in the preview, auto-hiding scrollbar | Hunk | 2 | snapshot |
| Status line drops low-priority items whole, never the mode badge | Hunk status line | 1–2 | test at 60 cols |
| Mouse: click rows, wheel, drag the divider | Hunk, rex-pack | 2 | `createTestApp` mouse test |

## Motion (ui in Wave 1, motion session in Wave 2)

Rules for every animation:
- Draw frames only while something moves; idle uses zero frames.
- `VALLOW_MOTION=off` or `motion = "off"` in the config shows end states at once.
- Nothing animates during a resize.
- Idle CPU stays under 1%. Measure it the way rex-pack's `ui/scripts/measure_cpu.sh` does.

| Animation | From | Duration | Wave |
| --- | --- | --- | --- |
| Braille wave + timer in the header while fallow runs | pi-tatui working state | while running | 1 |
| Each changed row settles: a fixed finding strikes through, fades and closes up; a new one fades in on an accent tint | pi-tatui settle line | 300 ms out, 600 ms in | 2 |
| "N fixed" counts up after a re-run | pi-tatui kpi | 400 ms spring | 1 |
| Health score gauge moves to the new score | rex-pack meters | 500 ms | 2 |
| Panel focus: border shifts to the accent | Hunk dividers | 120 ms | 2 |
| Overlay (help, action menu) slides in | Hunk pane reveal (180 ms outQuad) | 180 ms | 2 |
| Confetti when a panel reaches zero findings | pi-tatui `/confetti` | 2.5 s | 2 |
| Agent note arrives: the row's badge pulses twice | new | 600 ms | 2 |

## Use (ux)

| Feature | From | Wave | Check |
| --- | --- | --- | --- |
| One command table; help and footer hints built from it | Hunk AppCommand | 1 | help lists exactly the enabled commands |
| Config: `~/.config/vallow/config.json` and `.vallow.json` in the project; user keys replace defaults by command id | Hunk keymap | 1 | conflict and bad-key tests |
| Watch mode: re-run on file save, debounced 300 ms | Go v1 backlog, Hunk watch | 1 | test with a temp project |
| Undo the last suppress | Go v1 backlog | 1 | file content test |
| Command palette (`:`), fuzzy over the command table | tui `createFilter` | 2 | key test |
| `d` opens `hunk diff` beside Vallow in a Rex split; elsewhere `git diff` in `$PAGER` | rex-pack `d` | 2 | manual in Rex |
| Remember panel, folds and filter per project | Hunk state.json | 2 | restart test |

## Analysis (engine, core)

| Feature | Owner | Wave | Check |
| --- | --- | --- | --- |
| Version floor and a clear message below it | engine | 1 | test with a fake `fallow --version` |
| suppress, explain, audit `--base`, flags, trace, inspect | engine | 1 | fixture per command |
| Fix preview: `fallow fix --dry-run` shown as a diff before applying | engine + ui | 2 | fixture |
| Dupe ancestry (`src/analysis/ancestry.ts`) | core | done | 5 tests ported from Go |
| Own check: token-based duplicate blocks, compared with fallow on the same projects | core | 3 | precision and recall table vs fallow on 3 projects |

## Release (core, Wave 2)

- Package as `vallow` on npm with a `bin`. **Measured:** Node 24.22 refuses
  `.ts` under `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`),
  so the published package needs a build step (one bundled `.mjs`). Prove it with
  `npm pack` → `npm i -g ./vallow-*.tgz` → `vallow` in a fresh shell.
- Homebrew formula after npm works.
- README rewritten for v2. Go v1 tagged `go-v1` and removed (needs approval).
