# Review pass 6: release gate for v2.0

**Verdict: release v2.0: yes.** No problem blocks a task. Every task
from passes 1–5 works on this build. One problem slows a task, and it
occurs only at the 40×12 extreme (G1). The rest is polish.

Build: main at 6a478a4, `vallow` on PATH (`dist/js/main.js` built
20:46:45 on 2026-12-21, after the commit at 20:40:55). fallow 3.33.1.
Vallow ran in one new tab, `review-gate6`, in the `vallow` Rex session,
closed afterwards, with `VALLOW_CONFIG` pointing at a missing file and
an empty `VALLOW_STATE` per run. Every screen comes from `rex capture`.

All work ran on `/tmp` copies: `f6` (fixture-health with an empty
`node_modules` and a scratch `git init`, so runs are not degraded),
`pi-tatui`, `worst`, `empty-dir`, and `/tmp/vallow-claude-loop` for
Claude Code. After the pass, `git status` in `f6` shows only agy's
`useA` fix, and `pi-tatui` is clean.

Ratings: **blocks** a task, **slows** a task, **polish**.

## Gate tasks

| Task | Result |
| --- | --- |
| Fix one export: `a` → `x` | The menu lists `x  fix with fallow`. `x` previews `- export function useA` / `+ function useA` in `src/b.ts`; `↵` writes it: `▲ 1 fixed`, toast `fallow fixed: remove export useA · u undo`. `u`: `undid: remove export useA`, and `git status` is clean again. |
| `a` → `f` ignore | It previews `.fallowrc.json (new file)` with `ignoreExports` for `useA`, and offers `export` or `file` scope; `↵` writes it, and the header does not count it as fixed. `u` removes the file: `undid: ignore export useA in src/b.ts`. |
| Fix one export in the editor | `↵` opens nvim at line 7; `:s/^export //`, `:wq` → `▲ 1 fixed`, `refreshed in 214ms · 1 fixed`. |
| `--base HEAD~20` (pi-tatui) | The header reads `listing introduced`; the chips count the list (`unused files 17`). `i` changes it to `listing all` (47). `d` twice leaves one `vallow-diff` pane. |
| Clone compare | `c`: `clone-one.ts:1 ↔ clone-three.ts:1 · 1 line differs`, side by side; `.` moves to `clone-two.ts`; the keys show in the footer. |
| `?` | PANELS, MOVE, FINDING, VIEW and APP, with `t answered on fixed findings` when it applies. |
| `:` and `T` | `:theme` finds `theme  T`; `↵` opens the picker (`terminal`, `• nightingale`, …), `j` previews, `esc` restores. |
| fallow failing (`--fallow /nonexistent`) | Detail: `✗ fallow not found at /nonexistent`, the install command, `r refresh`. The list says `the cause and the fix are in Detail`. |
| Empty directory | `! no package.json here`, the reason, `Start Vallow in a project folder, or pass --root <dir>.` |
| 300×80 (`worst`) | Three columns, with the full 230-character path wrapped in the File row and a Comments column with its empty-state text. The `⚠` line explains itself: "Some findings may be missing; fine for a first look." |
| 40×12 (`worst`) | One panel over the Detail; CJK and emoji names aligned; `? help` in the footer. |
| Loop with `claude-agent` | Two comments (one asks for a fix, one says "Answer only"). In the picker, `claude-agent  claude · this project` is first and the cursor starts on `new pi beside vallow`. Claude Code simplified `classifyPositiveB`, replied in both threads, resolved one and left the "answer only" thread open: `▲ 1 fixed`, `✎ 1 open  ✓ 1 answered`. `t` on a row without a thread opens `✓ fixed  classifyPositiveB` with the answer. |
| Loop with agy (`vallow  agy`) | agy removed the `useA` export, explained `classify` without changing it, resolved one and left one open: `✎ 1 open  ✓ 1 answered`; `t` shows `✓ fixed  useA` and `↳ ◆ agy`. |
| `x` / `u` on a thread | `delete this comment and its reply? y delete · esc keep`, then `deleted with 1 reply · u undo`, then `2 notes restored`. `note list` shows both threads with their replies. |
| `q`, restart | `q` returns to the shell (`nu`). After a restart: `✎ 1 open  ✓ 1 answered`. |

## Slows a task

### G1. At 40×12 thread mode shows no comment text · ui

Key: `m`, `ctrl+s`, `t` on `worst` at 40×12.

```
╭─ QuarterlyStatementGenerato….ts:1 ───╮
│  generateQuarterlyStatementForInte…  │
│                                      │
╰──────────────────────────────────────╯
  thread  ✎ 1 open   r   R   x   esc
```

The stacked Detail has two inner rows, so the thread never fits, and the
footer drops the key labels. At 60×16 and 80×24 the thread reads in full
(review-5 F1 fixed). Expected: in thread mode at this size, the thread
takes the list's rows. This does not block v2.0, because one size up
works.

## Polish

| # | Key | Screen | Expected | Owner |
| --- | --- | --- | --- | --- |
| P25 | `t` on a row without a thread (fixed findings) | box title `src/clone-one.ts:1` over `✓ fixed  classifyPositiveB` (in `complex.ts`) | the title names the fixed finding's file | ui |
| P26 | `--base HEAD~20` | chips `unused exports 0  unused types 0` while listing introduced | drop groups with 0 | ui |
| P27 | `--base` | `i` is in neither the footer nor the header badge | `listing introduced · i all` | ux |
| P28 | `--root /tmp/vallow-review/empty-dir` | header `…/tmp/vallow-review/empty-dir`; `cd` starts show `/private/tmp/…` | one form (review-1 P8 is back for `--root`) | ui |
| P29 | `A` | the pi pane `vallow` shows `pi · unsent draft` | right if that pane holds a draft; not checked | — |

## Fixed since pass 5

F1 (threads under 100 columns, down to 60×16), F2 (`x fix with fallow`
wired, with preview and undo), P22 (start on the first panel with
findings), P23 (`1 open comment`), P24 (`esc  back` at 80×24).

## Release notes for core

- No request posted: nothing blocks a task.
- G1 and P25–P28 can follow in v2.0.x.
- Not covered by this pass: `npm pack` / `npm i -g` from a fresh shell
  (ROADMAP Release), light terminals, and motion with `VALLOW_MOTION=off`.
