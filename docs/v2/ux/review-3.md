# Review pass 3: the comment loop end to end

Build: main at c34a345, `vallow` on PATH (`dist/js/main.js`, built
01:09:38, one second after the commit). fallow 3.33.1.
Project: a fresh copy of fixture-health at `/tmp/vallow-review/w3`,
`VALLOW_STATE=/tmp/vallow-review/w3-state` (empty at start),
`VALLOW_CONFIG` pointing at a missing file. Vallow ran in a new tab
`review-loop` in the `vallow` Rex session, closed afterwards. The agent
was the agy pane in that session (`block:…e8c7`, foreground `agy`, cwd
`~/dev/vallow`). Every screen comes from `rex capture`.

Ratings: **blocks** a task, **slows** a task, **polish**.

## The check from the brief

| Step | Result |
| --- | --- |
| Comment on two findings | `m` on `useA` and `classify`: the composer opens under the detail; `↵` adds a line; `ctrl+s` saves. Rows show `✎1`; the status line shows `✎ 2 open`; the toast says `comment saved · A sends it to your agent`. |
| `A`, pick the agy pane | The picker lists 11 entries; agy shows as `vallow  agy`. `↵` gives `sent 2 open comments to agy · vallow`, and the prompt reaches agy. |
| agy answers both, resolves one | agy replied in both threads (`agent-1` → `user-1`, `agent-2` → `user-2`). It fixed both and resolved both, which its prompt allows, so I tested `R` reopen by hand. Its edits stayed in the `/tmp` copy. |
| Badges, toast, open count | A resolved thread draws `✓ ✎ you · resolved` with the reply under it. Reopened: `classify  ✎1 ◆1` and `✎ 1 open`. An agent reply from the CLI toasted `agent replied on classify · ]n`, and the row became `◆2`. `n` hides `◆` and keeps `✎`. |
| Comments survive `q` and a restart | They survive: `classify  ✎1 ◆2`, `✎ 1 open`, kept in `w3-state/notes/d9102a51.json`. But `q` never exits (D1), so the restart needed `ctrl+c`. |

Result: the loop works end to end; one problem blocks a task.

## Blocks a task

### D1. `q` closes the screen but the process never exits · ui

Key: `q` in normal mode, on a fresh start too (no `A`, no comments).
After `q` the full-screen UI is gone, and the pane shows the keys typed next:

```
clear; vallow
^[
```

`ps`: pid 74494 is still `S+` 12 s after `q`. `lsof` shows that only
`$TMPDIR/tui-agent-501/vallow/74494.sock` and kqueues are still open, so
the agent server's socket keeps Node alive (inferred). That server has
lived "for the whole run" since 5d28942 (`src/ui/app.ts:386-387`).
Nothing in the quit path at `:392-399` closes it. In pass 2, `q`
returned to the shell. Expected: `q` exits and the shell prompt returns.
`ctrl+c` works.

## Slows a task

### D2. The picker starts on a working session's pane · ux, agent-api

Key: `A`. The list opens with the cursor on row 1:

```
╭─ Send 2 open comments to ────────╮
│   v2-review                   pi │
│   v2-engine                   pi │
│   ...                            │
│   vallow                     agy │
│   vallow                      pi │
│   new pi beside vallow       new │
│   copy prompt               copy │
╰──────────────────────── 1 of 11 ─╯
```

One `↵` sends a 25-line prompt into the first pi pane, here the review
session itself. The cursor shows only as a background colour, so a
capture shows nothing but `8 of 11`. Expected on a first send: the
cursor starts on a safe entry ("new pi beside vallow" or "copy prompt"),
or on an agent pane whose cwd is the project. A busy agent is marked so
it can be skipped.

### D3. Thread keys hide behind `t`, which the footer never shows · ux

Key: `G` to `classify` (it has a thread), then `R`. Nothing happens.
`]n` answers `no later note`. The footer reads
`✎ 1 open  ↵ open  a actions  / filter  r refresh  ?  help  q  quit`.
`r`, `R` and `x` work only in thread mode, which `t` opens; I found `t`
in `?` and in `commands.ts`. Expected: `t comments` in the footer when
the selected row has a thread, or `R`/`r` working straight from the list.

### D4. A fixed finding takes its thread off the screen · ui, ux

After agy removed the export, `useA` left the result, and its thread
went with it: the question, agy's answer and the ✓. The thread is still
in `note list`, but no screen reaches it. Expected: resolved threads on
gone findings stay reachable, for example under "nothing selected" in
Detail, or as a `✓ 1 answered on fixed findings` line with a key.

### D5. The send goes into whatever the agent pane holds · agent-api

Before the run, agy's input held an unsent draft (`be the mi`). I cleared
it with `ctrl+u`, so I did not see this break. `rex send` appends to the
draft (inferred), so the agent would get `be the mi` plus the prompt.
Expected: the picker shows when a pane has input waiting and asks before
sending. Vallow should not clear the user's draft.

### D6. `note list --open` lists the user's replies as comments · agent-api

`vallow session note list fc600242 --open --author user` returned
`user-2` (the reopened root) and `user-3` (my reply in the same thread).
The status line counts `✎ 1 open`. An agent that follows the prompt
answers each one, so it may reply twice in one thread. Expected: one row
per open thread (its root), with its replies nested or flagged.

## Polish

| # | Key | Screen | Expected | Owner |
| --- | --- | --- | --- | --- |
| P11 | `A` `↵` | each command in agy's prompt is `/Users/xein/.local/share/mise/installs/node/24.22.2/bin/node /Users/xein/.local/share/mise/installs/node/lts/bin/vallow session …`; the prompt wraps to 25 lines, and agy asks approval for a prefix nobody can read | `vallow session …` when `vallow` on PATH is this build | agent-api |
| P12 | an agent reply | `↳ ◆ agent`, toast `agent replied on classify` | the agent's name, which the picker knows (`agy replied on classify`), as the brief shows | agent-api, ui |
| P13 | `r`, `ctrl+s` in thread mode | footer `r reply  R resolve  esc back to the list`; no `x delete` while the cursor is on my own reply | `x` shows when it is enabled | ui |
| P14 | `vallow session note list --help` | `vallow: unknown option --help` and the whole usage | `--help` prints the usage, exit 0 | agent-api |

## What held up

- The composer: multi-line input, `ctrl+s` saves, and the label names the
  finding (`Comment on useA`).
- The picker found agy by its foreground process and named it by
  its window.
- Replies nest under the thread root: agy's reply to `user-3` was stored
  with `replyTo: user-2`.
- `R` reopens and resolves. The label in the footer follows the state.
- Comments persist per project in `$VALLOW_STATE/notes/` and come back on
  restart, with badges and the open count.
- `n` hides only agent notes; user comments stay.
- Side result: circular dependencies now show the cycle
  (`Detail  src/a.ts → src/b.ts → src/a.ts`), which closes S7 from pass 1.
