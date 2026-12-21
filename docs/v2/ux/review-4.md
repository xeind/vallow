# Review pass 4: the comment loop again, and a first-time user's pass

Build: main at a296efa, `vallow` on PATH (`dist/js/main.js` built
12:12:54, 27 s after the merge). fallow 3.33.1. Vallow ran in a new tab
`review-loop4` in the `vallow` Rex session, closed afterwards, with
`VALLOW_STATE=/tmp/vallow-review/w4-state` (empty at start) and
`VALLOW_CONFIG` pointing at a missing file. The agent was the agy pane
(`block:…e8c7`), picked as `vallow  agy`. Every screen comes from
`rex capture`.

Projects (all copies under `/tmp/vallow-review`):
- `w4`: fixture-health. Its runs are degraded: no `node_modules`, no git.
- `w4h`: fixture-health plus an empty `node_modules` and a throwaway
  `git init`, so fallow reports nothing that degrades the analysis.
- `pi-tatui` (751 findings) and `worst`, as in pass 1.

Ratings: **blocks** a task, **slows** a task, **polish**.

## The loop, rerun

| Step | Result |
| --- | --- |
| `m` on `useA` and `classify` | `✎1` on both rows, `✎ 2 open`, and `t  comments` in the footer (review-3 D3 fixed). |
| `A` | The cursor starts on `new pi beside vallow` (`10 of 11`), so one `↵` no longer sends into a working session. |
| Pick `vallow  agy`, `↵` | `sent 2 open comments to agy · vallow`. The prompt is 6 short lines of `vallow session …` (P11 fixed). |
| agy answers | agy replied in both threads with `--agent agy`, resolved both and reran. Its edits stayed in `w4`. It needed no permission prompt this time. |
| Toast, badges, count | Toast `agy replied on a finding · ]n` (P12: named). `note list` returns one row per thread with nested `replies` and `agentName: "agy"` (D6 fixed). |
| Read agy's answers | **Not possible**: both findings were fixed, and their threads cannot be opened (E1). |
| `q`, restart | `q` returns to the shell (D1 fixed); comments come back on restart. |

## Blocks a task

### E1. Answers on fixed findings cannot be read · ux, ui

This is the loop's usual success case: the agent fixes what you
commented on, so the finding leaves the result. At that point its
thread, holding the agent's answer, has no way back onto the screen.

On `w4` (a degraded run) after agy fixed both, nothing anywhere names
the two answered threads. `src/ui/draw/thread.ts:91` returns no "gone"
threads when `isDegraded(result)`. Any project without `node_modules` or
outside git is degraded.

On `w4h` (not degraded), after `useA` was fixed, answered and resolved,
the summary appears only when the panel is empty (here forced with
`/zzz`):

```
╭─ Detail ─────────────────────────────────────────────────╮
│ nothing selected                                         │
│                                                          │
│ ✓ 1 answered on fixed findings · t reads them            │
```

Key `t`: nothing happens. `thread.open` (`src/ui/commands.ts:903`) is
enabled only when the selected row has a thread, and no command opens a
thread on a finding that left the result. With rows on screen, which is
the normal case, the summary does not show at all.

Expected: a place that always shows (the status line, e.g.
`✓ 2 answered · t`) and a key that opens those threads, also on a
degraded run. On a degraded run the summary can say that the finding may
come back.

## Slows a task

### E2. "working" in the picker comes from the pane's name · ux

Key: `A`. All seven `v2-*` panes show `pi · working`. `v2-look` and
`v2-motion` sit idle at their prompts, and Rex reports
`program_status.state: "done"` for `v2-look`. `src/ui/commands.ts:441-442`
marks any label starting with `v2-` as working:

```ts
// v2-* panes are the user's own working sessions (review-3 D2).
if (p.busy || p.label.startsWith("v2-")) return `${p.agent} · working`
```

This fits only this repo's sessions. Another user's busy pane named
`api` shows as free, and an idle `v2-` pane shows as working. Expected:
the state the pane reports (`AgentPane.state`, already read in
`src/session/panes.ts:65`). review-3 D2's safe start already covers the
risk the label rule was meant to cover.

### E3. `x` deletes a thread at once, with no undo · ux

Key: `t`, `x` on my own comment: `comment deleted, with its replies`.
The agent's answers go with it, no confirmation is asked, and `u` undoes
only suppressions. Expected: a confirmation when the thread has replies,
or an undo like suppress has.

## Polish

| # | Key | Screen | Expected | Owner |
| --- | --- | --- | --- | --- |
| P15 | `A` `↵` | prompt line 2: "Run Vallow's CLI as `vallow`, not a `vallow` on PATH." | one clear sentence, e.g. "Use `vallow` (on PATH, this build)." | agent-api |
| P16 | agy reply after its rerun removed `useA` | toast `agy replied on a finding · ]n`; `]n` then has nowhere to go | name the finding (`useA`, as `goneName` does) and drop `]n` when the finding has left | ui |
| P17 | `:` `sup` | `suppress`, then `scroll preview up`, `up`, `half page up`, `previous group` | rank prefix and word-start matches first; drop scattered matches | ux |
| P18 | `:` | the box width changes with each letter typed | a fixed width | ui |
| P19 | `--fallow /nonexistent` | Detail gives the cause and the fix, but the list still says `fallow failed: see the status line` | the list points to the Detail text, or stays empty | ui |
| P20 | `R`, `t` in a thread | a long toast pushes `R reopen`, `x delete` and the `esc` label out of the footer (`r  reply   esc   ?  help`) | mode keys keep their place, and the toast is cut first | ui |
| P21 | `a` | menu: suppress, open, copy, ignore in .fallowrc | fallow's fix (`remove-export (auto)`, `delete-file`) as the ROADMAP fix preview plans (v2.1) | engine, ux |

## Fresh eyes: what a first-time user meets

- First screen: the hint footer (`j down  ↵ open  ⇥ next panel  / filter  ?
  help  a actions`) tells you where to start. `⚠ 2 warnings: analysis
  incomplete` shows on every run of a project without `node_modules`, and
  nothing says it is safe to ignore for a first look (polish, ui).
- `--fallow /nonexistent`: `✗ fallow not found at /nonexistent`, the
  install command and `r refresh` (review-1 S2 fixed).
- Empty dir: `! no package.json here`, plus what to do (fixed).
- `:` palette and `T` theme picker are drawn and work (review-2 C1 fixed);
  67 themes, `terminal` first.
- `a` draws its menu (review-1 S1 partly fixed: no fallow fix yet, P21).
- At 40×12 the composer, the `✎1` badge and `✎ 1 open` fit; CJK input
  wraps right.
- Circular dependencies show the cycle (review-1 S7 fixed).
- The header path uses one form, `/private/tmp/…` (review-1 P8 fixed).

## Fixed since pass 3

D1 (`q` exits), D2 (safe start), D3 (`t` in the footer, `R` from the
list), D6 (one row per thread), P11 (short prompt), P12 (agent named),
P14 (`note list --help` prints its usage, exit 0). D4 is open again as E1, D5 was not
retested (agy's input was empty), and P13 is replaced by P20.
