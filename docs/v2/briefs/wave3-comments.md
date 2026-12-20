# Brief: comment like Hunk, reach your own agent, and agy's fixes

Asked 2026-12-20: "make it easy to comment and connect to my agent, like
Hunk." Today an agent can leave notes, but the user cannot write one in
the TUI, notes have no replies, and the only agent link is `p`, which
starts a new pi. Hunk's loop: you comment while you review, then tell
your agent; it reads your comments, answers inline, and you see the
answers arrive.

Core is done on main: `Note.replyTo`, `Note.resolvedAt`, actions
`note-resolved` / `note-reopened` (act on the thread root), helpers
`threadRoot()` and `openUserThreads()` in src/core/session.ts. Removing
a note removes its replies.

## Step 0, first: agy's blockers (docs/v2/ux/review-agy-1.md)

| # | Owner | Fix |
| --- | --- | --- |
| B1 | ux | `runCommand` defers `cmd.run` to a microtask, so keys typed in one burst run in the old mode: `:dupes` ran `s` (suppressed a file) and `p` (started pi). Run the command synchronously; only the returned promise is async. Test: `type(":dupes")` in one call leaves files and panes alone. |
| B2 | agent-api | `delegate.ts:95` passes `REX_BLOCK` to `rex run -s`, which takes a session. Use `-b` or the session id. |
| B3 | agent-api | `rerun --delegation` on a degraded run answers ok "fixed none". Answer an error: "analysis incomplete; d-1 stays open". |
| S1 | ux | ctrl+c quits from every mode. |
| S2 | ux | `]` for preview scroll leaves `]…` pending and steals the next `n`. |
| S3 | ux, ui | a `T` pick loses to config `theme` on restart; save the picked name and say when config pins the theme. |
| S4 | ui | clamp wheel scrolling of the preview as the keys do. |
| S6 | agent-api | `agent.ts` should read `Command.agent`, not its own lists. |
| S7 | look | first frame on a fresh state focuses Dupes: check whether OSC/DA1 replies from the probe leak in as keys. |
| P2 | agent-api | EPIPE when piping `findings --json` to `head`: exit 0. |
| P4 | ui | in `--base` mode, chip counts follow `i`. |

## The loop to build

1. **Comment (ux, ui).** `m` on a finding opens a composer under the
   detail: multi-line, `ctrl+s` saves, `esc` cancels and keeps the draft
   per finding. On a selected note: `r` replies, `x` deletes your own,
   `R` resolves or reopens the thread. Rows with an open user comment
   show `✎N`; agent replies keep `◆N`. User notes always show; `n` only
   hides agent notes.
2. **Send to my agent (agent-api, ux, ui).** `A` opens a picker of agent
   panes in this Rex session (pi, claude, codex, agy, opencode: read each
   block's foreground process as `rex block call <id> process` does),
   plus "new pi beside vallow" (today's `p`) and "copy prompt". Picking a
   pane sends one message with `rex send` + `enter`: the session id, how
   many comments are open, and "run `vallow skill show`, answer each of
   my comments in its thread with `vallow session note reply`, resolve
   the ones you fixed, then `vallow session rerun`". Remember the pane
   per project; `A` `A` sends there again. Outside Rex, copy the prompt.
3. **Agent side (agent-api).** `vallow session note list --author user
   --open`, `note reply <note-id> --body`, `note resolve <id>`,
   `note reopen <id>`. The skill text says: first read open user
   comments, answer in the thread, not with a new note.
4. **Seeing it land (ui, motion).** A new agent reply pulses its badge
   and toasts `agy replied on useA · ]n`. A resolved thread draws dim
   with ✓. The status line shows `✎ 3 open` while comments wait.

## Checks

| Part | Owner | Check |
| --- | --- | --- |
| keys m, r, x, R, A, A A; composer and picker state | ux | key tests |
| composer, thread, badges, picker, toast, status count | ui | 200×60 and 80×24 snapshots |
| note list/reply/resolve/reopen, pane discovery, send, skill | agent-api | CLI tests on a temp socket; a fake `rex` on PATH for send |
| reply pulse | motion | stepped-time test |
| the loop end to end | review | in Rex: comment on two findings, `A` to an agy pane, it answers both and resolves one; read with rex capture |

## Motion: the wave runs right to left

Measured 2026-12-20: in `src/ui/motion/wave.ts` the crest moves left to
right (brightest cell 0 → 9 over 1.2 s), but `lag = (HOLD * i) / cells`
makes the right-hand cells change first, so each step ripples right to
left; a 261 ms refresh shows only that ripple. Make cells change left
first, and test that between two frames no cell changes before a cell
to its left.
