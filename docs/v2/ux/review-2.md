# Review pass 2

Build: main at efb8252 (`node src/main.ts`, fallow 3.33.1), run from
`~/dev/vallow`. Rex session `review-pass2`, closed after the pass, with
`VALLOW_STATE=/tmp/vallow-review/state` and `VALLOW_CONFIG` pointing at a
missing file, so the run starts as a first run on a fresh machine.
Projects as in pass 1, as fresh copies under `/tmp/vallow-review`.
Every screen comes from `rex capture` after the key named.

Ratings: **blocks** a task, **slows** a task, **polish**.

## Summary

The layout, help, clone names, number formatting and mouse work, and idle
CPU is 0. Most of workstreams 1, 2 and 3 never reach the screen. The
modules are built and tested, but `src/ui/app.ts` does not wire them in:
`rg -n "startView|hintEntries|firstScreen|createMotion|setTheme|probeAtStart" src/ui/app.ts src/main.ts`
finds nothing. The `[ux → ui]`, `[motion → ui]` and `[look → ui]` lines
in REQUESTS.md that ask for this wiring are still open. Two problems
block a task, and the done condition in UX-PLAN is not met.

## Tasks

| Task | Result |
| --- | --- |
| Find and fix one unused export | Done through `↵`. A file broken by a typo is still reported as "4 fixed" in a toast (C2). |
| Review a branch with `--base` | Done. `d` reuses one `vallow-diff` pane. The filter is still invisible (S3). |
| Compare a clone's copies | Done. `c`, `.` and `,` show in the footer. |
| Find what `?` offers | Done at 40×12 and up. Help scrolls, and `T` is missing (C1). |
| Recover from `--fallow /nonexistent` | Same as pass 1: "see the status line" (C1). |
| New keys: `:`, `T`, mouse, first-run hint | Mouse works. `:` and `T` show nothing. No hint line, and no state.json is written (C1). |

## Blocks a task

### C1. First-minute screens, palette, themes and motion are not wired · ui

Key `:`, after which the screen does not change except the footer:

```
  commands   ↵  run   esc  close
```

Typing `abc` removes `↵ run`. Typing `help` and `↵` opens help, so the
palette works, but nobody can see it. Other gaps:
- `T` does nothing and is missing from `?`. `theme.pick` stays disabled
  because `ctx.themes` is never set.
- No first-run hint shows, although the state dir was empty.
- `q` writes no `state.json`, so nothing is remembered.
- `--fallow /nonexistent` still shows `fallow failed: see the status
  line`, and an empty dir shows `✓ no findings`. ux's `firstScreen` is
  not drawn.
- `a` still draws no menu; only the footer changes (pass 1 S1).
- `app.ts:11,48` still uses `createFixedMotion`, so the motion clock,
  `VALLOW_MOTION` and the themes have no effect.

Expected: the `[ux → ui]` line on workstream 1, the `[motion → ui]` lines
(1)–(11) and the `[look → ui]` lines 43–46, all landed.

### C2. A degraded run still reports fixes and a clean panel · ux, ui

Key: `↵` on `useA`, `0x` in nvim (leaves `xport function useA()`), `:wq`.

```
 ◆ vallow  …/fixture-health     ✓ 6 findings · 143 ms   ⚠ 3 warnings: analysis incomplete
╭─ 1 Dead Code  0 ──────────────────────╮
│ ✓ no findings                         │
  ↵  open ...                       refreshed in 143ms · 4 fixed
```

The header no longer counts fixes, and the parse message can be read in
Detail when nothing is selected. Two problems remain:
- The toast says `4 fixed`, from `src/ui/commands.ts:234`. It does not
  check `isDegraded`.
- The panel says `✓ no findings`, from `src/ui/draw/list.ts:244`.

The warning count moves only from 2 to 3, because node_modules was
already missing, so the user is led to believe the fix worked. Expected:
no "fixed" in the toast on a degraded run, and an empty list there that
reads `no findings · analysis incomplete`.

## Slows a task

| # | Key | Screen | Expected | Owner |
| --- | --- | --- | --- | --- |
| S3 | start with `--base HEAD~20` | chips `unused files 47`, list `1 of 17`; no badge | a badge such as `introduced only · i all`, and chips that count the list | ui |
| S3b | `j` `j` `i` | the list scrolls to rows 10–18; the cursor is on row 19, out of view | the selected row stays visible after `i` | ux |
| S7 | `1` on fixture-health, `a.ts` | Rule, File, Line; no cycle | `src/a.ts → src/b.ts → src/a.ts` (fallow sends `files`, convert.ts reads `cycle`) | engine |
| S9 | `l` ×5 on ai-job-search | `class method 4`, row `cdp.ts  gui/scripts/`; `@e2e-dev/core` with no location | `Chrome.viewport` and `unused class members`; the first `imported_from` place | engine |
| P1 | `s` on `PART_TOKENS` at 120 cols | toast `suppressed compact-tool-rows/chat-animation/dashboard.ts:25…` (the `· u undo` part is cut); header `▲ 1 fixed` | cut the path, not the undo hint; a suppress is not counted as fixed | ui (toast width), core (fixedIds) |

## Polish

| # | Key | Screen | Expected | Owner |
| --- | --- | --- | --- | --- |
| P8 | none | `/private/tmp/vallow-review/worst` (cd start), `…/tmp/vallow-review/empty-dir` (`--root`) | one form of the path | ui |
| P9 | none, 80×24 on `worst` | File row wraps to 2 lines and stops at `…/features/` with no `…`; the file name is not in the row | mark the cut with `…`, or end the row with the file name | ui |
| P10 | none, fixture-health | Detail `⚠ analysis incomplete: node_modules · node modules mis…` names only the first warning | name the most serious warning (a parse failure) first | ui |

I did not retest P6 (how compare lines up copies of unequal length).

## Fixed since pass 1

- B1: at 40×12 one panel sits over the detail and the title lists
  `1 Dead 7 · 2 Dupes 1 · 3 Health 7`; findings can be read; `? help`
  stays in the footer.
- B2: help scrolls with `j`/`G`, marks `j ↓ more` / `k ↑ back`, and has a
  scrollbar.
- B3, engine part: diagnostics reach the screen as a header `⚠ N
  warnings`, a line in Detail, and the full messages when nothing is
  selected.
- S4: `d` reuses one pane labelled `vallow-diff`.
- S5: `c`, `.` and `,` are in the footer.
- S6: clones are named by place (`clone-one.ts:1 ↔ clone-three.ts:1 +1`),
  and fallow's name moved to a `Name` row.
- S8: the File row wraps; at 300×80 it holds the whole path.
- S10: `? help` is the last key to drop.
- P2, P3: `2,734 findings`, `2,000 of 2,000`, and no chip touches the border.
- P5: `/shortAmount_19` lands on the first match.
- P7: emptying Dead Code moves focus to Dupes.
- 300×80 adds a Notes column with a clear empty state.

## What held up

- Mouse: a click on the fourth row selects it, and the wheel scrolls the
  list by three rows (SGR mouse sent through `rex block call write`).
- Idle CPU: 0.00 s of CPU over 20 s on the 2,734-finding report
  (`ps -o cputime`, a rough reading, not measure_cpu.sh).
- Emoji, CJK and Polish names stay aligned at 40, 80, 120 and 300 columns.
- Suppress and `u` leave the file as it was in git.
