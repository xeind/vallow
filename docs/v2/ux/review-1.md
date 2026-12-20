# Review pass 1

Build: be19226 (`node src/main.ts`, fallow 3.33.1). The pass ran on the
working tree from 21:40; no file under `src/` changed after 21:38, and
`git status` shows `src/` equal to be19226, so the findings hold for it.
Panes: Rex sessions `review-vallow` and `review-sizes`, closed after the pass.
Every screen below comes from `rex capture` after the key named.

Projects, all scratch copies under `/tmp/vallow-review` so suppress and
editor fixes never touched `~/dev`:

| Project | Findings | Why |
| --- | --- | --- |
| `fixture-health` (vallow.nvim) | 10 | the reference fixture |
| `pi-tatui` | 751 | real TS project, hundreds of findings, git history for `--base` |
| `ai-job-search` | 349 | real TS/TSX project, many dead-code sections |
| `worst` | 15 | fixture-health plus a 230-character path, CJK, emoji and Polish file names |
| `big-2000.json` | 2,734 | pi-tatui's report with 2,000 unused exports, through `--input` |

Ratings: **blocks** a task, **slows** a task, **polish**. Owners follow the
table in UX-PLAN.md.

## Tasks

| Task | Result |
| --- | --- |
| Find and fix one unused export | Done through `↵` (nvim at the line), save, auto re-run. No key applies fallow's fix (S1). A typo in the fix was reported as "4 fixed" (B3). |
| Review a branch with `--base` | Done (`--base HEAD~20` on pi-tatui); `d` opened Hunk. The "introduced only" filter is invisible (S3). |
| Compare a clone's copies | Done with `c`, `.` and `,`, found only through `?` (S5). |
| Find what `?` offers | Clear at 80×24 and up. At 12 rows it shows one section and cannot scroll (B2). |
| Recover from `--fallow /nonexistent` | Possible: read the far-right status line, quit, start again. No next step offered (S2). |

## Blocks a task

### B1. At 40×12 no finding can be read · ui

Key: none, pane resized to 40×12 on `worst`.

```
 ◆ vallow  wor…  ✓ 15 findings · 149 ms
╭─ 1 Dead Code  7 ─╮╭─ QuarterlySt… ───╮
│ … …              ││  generateQuart…  │
│▌2   gen… Quarte… ││                  │
╰───────── 2 of 4 ─╯│  Rule        u…  │
╭─ 2 Dupes  1 ─────╮│                  │
│  Clones 1        ││▌   1 export funct│
╰──────────────────╯│    2   return 1; │
╭─ 3 Health  7 ────╮│    3 }           │
│ …                ││    4             │
╰──────────────────╯╰──────────────────╯
  ↵  open   a  actions   /  filter
```

Expected: one panel at a time, full width, with the detail behind `↵` or
below it (UX-PLAN workstream 4 "under 100 columns the panels stack").
Today each panel gets one row, Health shows no row at all, the group
chips read `… …`, the rule reads `u…`, and `? help` has left the footer,
so the user cannot even find the keys. At 80×24 the layout works.

### B2. The help overlay cannot scroll · ui (draw), ux (keys in help mode)

Key: `?` at 40×12, then `j`, `j`, `j`, `G`.

```
╭╭─ Keys ─────────────────────────────╮╮
││  PANELS                            ││
╰│  ⇥         next panel              ││
╭│  ⇧⇥        previous panel          ││
││  1         Dead Code               ││
╰│  2         Dupes                   ││
╭│  3         Health                  ││
││  l → J     next group              ││
╰╰──────────────────────── esc close ─╯╯
```

Expected: `j`/`k` or the wheel scroll the list, and the frame says more
is below. Today the screen never changes, so MOVE, FINDING, VIEW and APP
stay out of reach on any pane under about 24 rows.

### B3. A broken file reads as fixed; fallow's warnings are dropped · engine, then ui

Key: `↵` on `useA` in fixture-health, an edit that left `xport function
useA()` in `src/b.ts`, `:wq`.

```
 ◆ vallow  /private/tmp/vallow-review/fixture-health    ✓ 6 findings · 839 ms    ▲ 4 fixed    fallow 3.33.1
╭─ 1 Dead Code  0 ────────────────╮╭─ Detail ───────────
│ ✓ no findings                   ││ nothing selected
```

Expected: a warning that `src/b.ts` did not parse and the counts are not
to be trusted. fallow says so in `workspace_diagnostics` (kind
`source-parse-degraded`, `degrades_analysis: true`), but
`src/engines/convert.ts:25` puts that key in `NOT_FINDINGS` and nothing
reads it. The user who checks their fix sees four findings "fixed" by a
syntax error.

The same gap gives a false clean screen in two more cases:
- `--root` on an empty directory with no `package.json`: `✓ 0 findings`,
  `✓ no findings`.
- A project without `node_modules` (the fixture copies): fallow warns that
  imports and dependencies can be misreported; Vallow shows nothing.

## Slows a task

### S1. `a` draws no menu, and the menu cannot apply fallow's fix · ui (draw), ux (commands)

Key: `a` on `useA`. The only change on screen is the footer:

```
  actions   s  suppress   o  open   y  copy   esc  close
```

Expected: a menu beside the row that lists what the detail promises
(`Fixes  remove-export (auto), suppress-line`). `src/ui/draw/view.ts:91`
draws only the help overlay. The menu commands (`src/ui/commands.ts:522-525`)
offer suppress, open and copy, so `remove-export (auto)` has no key; the
fix goes through the editor. ROADMAP lists the fix preview for v2.1.

### S2. fallow failing: the reason sits at the far right, with no next step · ux (first minute), ui

Key: start with `--fallow /nonexistent`, then `r`.

```
 ◆ vallow  /private/tmp/vallow-review/fixture-health                    ✗ fallow failed
╭─ 1 Dead Code  0 ──────────────────╮╭─ Detail ───────────────
│ fallow failed: see the status line ││
  /  filter   r  refresh   ?  help   q  quit                    fallow: spawn /nonexistent ENOENT
```

Expected: the message in the empty Detail pane, in words ("fallow not
found at /nonexistent"), with the fix (`--fallow` path, or the install
command) and `r` to retry. On a 212-column pane the reason is 150 columns
from the panel that points to it. `r` repeats the same error with no
change on screen. Workstream 1 covers this; the screen text is here so
the check can use it.

### S3. `--base` hides most findings and does not say so · ux (state), ui (draw)

Key: start pi-tatui with `--base HEAD~20`.

```
 ◆ vallow  …/pi-tatui      vs HEAD~20 · ✗ fail · 120 introduced · 69 files   fallow 3.33.1
╭─ 1 Dead Code  53 ──────────────────────────────╮
│  unused files 47  unused exports 4  unused types 1  …
│▌ 1+  session.ts                …/chat-animation/
╰──────────────────────────────────────── 1 of 17 ─╯
```

The chip says 47 unused files and the list holds 17: "introduced only"
is on by default and nothing on screen says so. `i` shows all 47, but:
- no badge or footer item shows which mode is on;
- the help label stays "introduced only" in both states;
- the cursor keeps its index (row 17, `user-bash-rows.ts`) instead of
  the finding it was on.

Expected: a badge such as `introduced only · i all`, chip counts that
match the list, and the cursor kept on the same finding. The panel
totals (53 + 86 + 223) also do not relate to "120 introduced" in the
header.

### S4. `d` opens a new Hunk pane on every press · ux

Key: `d` on row 1, `j`, `d`. Two new panes, both labelled `shell`, both
running `hunk`. Expected: one diff pane, labelled `vallow-diff` or
similar, reused for the next file.

### S5. Compare keys are only in `?` · ux (footer places)

Key: `2` (Dupes, clone selected). Footer:

```
  ↵  open   ␣  expand   a  actions   /  filter   r  refresh   ?  help   q  quit
```

`c` compare, `.` and `,` (next and previous pair) never show in the
footer, during compare either. A user finds them only by opening `?`
while a clone is selected; on Dead Code `?` does not list them.

### S6. Clones named by fingerprint or a stray word · ui (`src/ui/draw/model.ts:70`)

Key: `2` on pi-tatui.

```
│   1   ▸ at                                  ×3 · 109 lines │
│   2   ▸ dup:7e5c8ac9                         ×2 · 47 lines │
│  14   ▸ handlers ·2                          ×2 · 23 lines │
```

When fallow gives no `suggested_name`, the row falls back to the
fingerprint. fallow's names can also be stray tokens (`push` for the
`formatReport*` clone in fixture-health, `at`, `now`). Expected: a
fallback that says where the copies are, such as
`particles.ts:82 ↔ confetti_v1_reference.ts:79`.

### S7. A circular dependency shows one file, not the cycle · engine (`src/engines/convert.ts:52`)

Key: `1` on fixture-health after the fix. Row `a.ts  src/`; detail shows
Rule, File, Line, Fixes and the code of `a.ts`. fallow 3.33.1 sends the
cycle as `files: ["src/a.ts", "src/b.ts"]` (and `edges`); convert.ts
reads `cycle`, which is absent, so `detail` stays empty. Expected:
`src/a.ts → src/b.ts → src/a.ts` in the row or the detail.

### S8. Long paths lose the directory everywhere · ui (detail)

Key: `l`, `j` on `worst` at 120×40.

```
╭─ QuarterlyStatementGeneratorWithMultiCurrencyReconci… ───╮
│  generateQuarterlyStatementForInternationalCustomerAcc…  │
│  File        QuarterlyStatementGeneratorWithMultiCurre…  │
```

The title, the symbol and the File row all cut the end, so the directory
and the extension are gone and nothing on screen holds the full path
(only `y` copies it). Expected: the File row wraps; the title cuts in the
middle. At 300×80 the File row still cuts, to `…/features/…`.

### S9. Unused class members show the file, not the member · engine (`src/engines/convert.ts:50`)

Key: `l` five times on ai-job-search.

```
│ … unused dev dependencies 2  class method 4   unresolved imports 1  … │
│▌1   cdp.ts                                          gui/scripts/ │
```

fallow sends `parent_name: "Chrome"`, `member_name: "viewport"`, `line:
59`; the symbol reads only `export_name`, `package_name` and `specifier`.
Expected: `Chrome.viewport` and a chip named "unused class members" like
the others (the chip uses fallow's `kind`, `class_method`). Unlisted
dependencies show no location although `imported_from` has two.

### S10. The footer drops `? help` first · ui (status line)

Key: none, 40×12 (screen in B1): `↵ open  a actions  / filter` stay,
`r`, `?` and `q` go. In actions mode `y copy` and `esc close` go. Expected:
`?` and `esc` are the last to drop, since they lead to everything else.

## Polish

| # | Key | Screen | Expected | Owner |
| --- | --- | --- | --- | --- |
| P1 | `s` on `PART_TOKENS` | toast `suppressed …:25` replaced within a second by `refreshed in 450ms`; header `▲ 1 fixed` | "suppressed · u undo" kept for a few seconds; a suppress not counted as fixed; `▲` reads as "more", use `✓ 1 fixed` | ux |
| P2 | none, `big-2000.json` | `✓ 2734 findings`, `Dead Code  2161`, `2000 of 2000` | `2,734` (Intl.NumberFormat) | ui |
| P3 | none, 120 cols, 4-digit counts | `unused types 2  …││` | one space before the border | ui |
| P4 | none, 80×24 on `worst` | `used  uses-unicode.ts` (drops `src/` without `…`), `未使用の関数  ユーティリティ…` (cuts `.ts`) | cut the directory from the left with `…`, keep the file name | ui |
| P5 | `/` `shortAmount_19` | cursor lands on match 6 of 6 | cursor on the first match | ux |
| P6 | `c` on pi-tatui `dup:7e5c8ac9` | copies of 23 and 47 lines compared by position: `33 lines differ` | align the two sides by content (a line diff), so equal lines face each other | ui |
| P7 | `:wq` after the last Dead Code fix | panel `✓ no findings`, Detail `nothing selected` | move focus to the next panel with findings | ux |
| P8 | none, `/tmp/...` roots | header shows `/private/tmp/...` for `cd` starts and `/tmp/...` for `--root` | one form | ui |

## What held up

- Emoji and CJK names (`launch-🚀.ts`, `未使用の関数`, `Ølstrøm-Wiśniewska.ts`):
  widths correct, borders aligned at 40, 80, 120 and 300 columns.
- 2,734 findings: `G`, `l` and filtering answer at once; the list
  position (`2000 of 2000`) stays right.
- `↵` opens nvim at the finding's line; Vallow comes back and re-runs.
- Suppress writes `// fallow-ignore-next-line unused-export` above the
  line; `u` removes it and the file matches git again.
- `d` in `--base` mode opens Hunk on the right file in a Rex split.
- 300×80 fills cleanly; nothing stretches or breaks.
- Bad `--root` and bad fallow flags show fallow's own message.
- Compare names the pair (`clone-one.ts:1 ↔ clone-three.ts:1 · 1 line
  differs`) and `.`/`,` step through pairs.
