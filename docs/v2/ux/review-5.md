# Review pass 5: the loop with Claude Code and agy, then a first-time user's pass

Build: main at 0655b84, `vallow` on PATH (`dist/js/main.js` built
17:07:40). fallow 3.33.1. Vallow ran in new tabs (`review-loop5`,
`review-loop5b`) in the `vallow` Rex session, closed afterwards, each
with an empty `VALLOW_STATE` under `/tmp/vallow-review/` and
`VALLOW_CONFIG` pointing at a missing file. Every screen comes from
`rex capture`.

| Run | Project | Agent pane |
| --- | --- | --- |
| Claude Code | `/tmp/vallow-claude-loop` (git, `node_modules`, not degraded; core had already removed `useA` there, so I left its files alone) | `claude-agent` (`claude` 2.1.353) |
| agy | `/tmp/vallow-review/w5`: fixture-health with an empty `node_modules` and a scratch `git init`, not degraded | `vallow  agy` |

In each run, one comment asks for a fix and one says "Answer only, do
not change it", so the agent should leave one thread open.

Ratings: **blocks** a task, **slows** a task, **polish**.

## The loop

| Step | Claude Code | agy |
| --- | --- | --- |
| `m` on two findings | `✎1` on `classify` and `formatReportTwo`, `✎ 2 open`, toast `comment saved · A sends it to your agent` | the same on `useA` and `classify` |
| `A` picker | `claude-agent  claude · this project` first; only `v2-review` (me) shows `· working`; the cursor starts on `new pi beside vallow` | `vallow  agy` on row 4; `claude-agent` listed after the pi panes |
| Send | `sent 2 open comments to claude · claude-agent` | `sent 2 open comments to agy · vallow` |
| Agent works | Claude Code ran `vallow session compare`, split `classify`, checked 36,864 inputs against the old version, replied in both threads, and resolved one | agy removed the `useA` export, explained `classify`'s score, resolved one and left one open |
| Result on screen | `▲ 2 fixed`; status `✎ 1 open  ✓ 1 answered`; `formatReportTwo  ✎1 ◆1` | `▲ 1 fixed`; `✎ 1 open  ✓ 1 answered`; `classify  ✎1 ◆1` |
| Read the answer on the fixed finding | `t` from the list: `✓ fixed  classify · fallow no longer reports this finding; its comments stay`, then the thread and `↳ ◆ claude` with the full answer (review-4 E1 fixed) | not repeated |
| `q`, restart | `q` returns to the shell; the restart shows `✎ 1 open  ✓ 1 answered` | `q` returns to the shell |
| `x`, then `u` | `delete this comment and its reply? y delete · esc keep`, then `deleted with 1 reply · u undo`, then `2 notes restored`. `note list` shows both threads back (review-4 E3 fixed) | — |

Result: the loop works end to end with both agents, at 100 columns
and wider.

## Blocks a task

### F1. Under 100 columns a comment thread never shows · ui

Key: `t` on `classify` (`✎1 ◆1`) in `w5`. At 80×24, thread mode starts
(footer `thread  ✎ 1 open  ✓ 1 answered   r  reply   R  resolve   esc`),
but the stacked Detail still draws the finding and its code:

```
╭─ src/complex.ts:1 ───────────────────────────────────────────────────────────╮
│  classify                                                                    │
│  File        src/complex.ts                                                  │
│  Cyclomatic  21                                                              │
│ ✎ 2 comments · t reads the thread                                            │
│▌   1 export function classify(a: number, b: number, c: number, flag: string):│
```

Measured: on a 30-row pane, the thread text (`✎ you`, `◆ agy`) shows 0
times at 99 columns and 2 times at 100. At 40×12 and 60×16 the footer
also loses `r`, `R` and `x`, so thread mode shows nothing to read and no
key but `esc`. On any pane under 100 columns, which is UX-PLAN's stacked
layout, the user cannot read their own comment or the agent's answer.

Expected: in thread mode the stacked Detail draws the thread in place
of the stats and code, as the side-by-side layout does.

## Slows a task

### F2. fallow's fix is built but not wired · ui

Key: `a` on `PART_TOKENS` in pi-tatui (Detail: `Fixes
remove-export (auto), suppress-line`). The menu offers `s` suppress,
`o` open, `y` copy, `f` ignore in .fallowrc, and `esc`. `x fix with
fallow` is missing. `menu.fix` (`src/ui/commands.ts:1020`) is enabled
only when `ctx.fixPreview` is set, but nothing sets it:
`rg -n fixPreview src/main.ts src/ui/app.ts` finds nothing. P21 is done
in ux and not yet reachable. Expected: `x fix with fallow` in the menu for
dead-code findings with an auto fix.

## Polish

| # | Key | Screen | Expected | Owner |
| --- | --- | --- | --- | --- |
| P22 | start on `/tmp/vallow-claude-loop` | focus on the empty `1 Dead Code  0` panel, Detail `nothing selected`, while Health has 5 findings | start on the first panel with findings, as emptying a panel already does (review-1 P7) | ux |
| P23 | `vallow session rerun` | `4 notes (1 open comments)` (agy quoted it) | `1 open comment` (`src/session/server.ts:395`) | agent-api |
| P24 | `t` at 40×12, 60×16, 80×24 | footer `esc` with no label | `esc back`, as at 120 columns | ui |

## Fresh eyes: what a first-time user meets

- `?` lists `t  answered on fixed findings` when such threads exist, and
  the status line counts `✓ 1 answered`. A new user sees where the answer
  went.
- `:` `sup` now lists only `suppress`, and the box keeps its size (P17,
  P18 fixed).
- The picker reads each pane's real state and puts the pane working in
  this project first (review-4 E2 fixed).
- Claude Code's empty input is no longer mistaken for a draft: the send
  went through with no draft warning.
- The theme picker, failure screens and 40×12 list layout still hold
  (as in pass 4).

## Fixed since pass 4

E1 (answers on fixed findings: status count, `t` from the list, a
`✓ fixed` header), E2 (real pane state), E3 (confirm and undo for `x`),
P15 (agy's prompt reads "Use `vallow` (on PATH, this build)."; both
agents ran `vallow` without trouble), P17, P18. P21 is built but unwired (F2).
I did not see P16, P19 or P20 on screen this pass.
