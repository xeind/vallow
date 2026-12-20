# UX upgrade plan

Goal: Vallow feels as finished as Hunk. You know what to do on the first
screen, every action answers within a frame, motion shows what changed,
and nothing breaks on long names, small terminals or empty projects.

Written 2026-12-20, after Wave 1 and the three use cases
(`briefs/wave2-usecases.md`). Rules as in PLAN.md: own paths only,
requests in REQUESTS.md, no git writes, verify before a turn ends.

## Start gate

The new sessions (motion, look, review) design first and edit code only
after core posts `[core → all] round committed` in REQUESTS.md. Until then
they write their design note in `docs/v2/ux/<session>.md`. The current
round touches `src/ui/motion` and `src/ui/theme`, so code edits before the
commit would mix two sessions' work in one uncommitted file.

## Ownership changes

| Path | Before | Now |
| --- | --- | --- |
| `src/ui/motion/` | ui | **motion** |
| `src/ui/theme/` | ui | **look** |
| `docs/v2/ux/` | — | each session its own file; **review** owns `review-*.md` |
| `src/ui/draw/`, `src/ui/app.ts`, `src/main.ts` | ui | ui |
| `src/ui/state.ts`, `commands.ts`, `keys.ts`, `flows/`, `src/config/` | ux | ux |

## Workstreams

### 1. First minute (ux, with ui drawing)
- Empty and error states that tell you the next step: fallow missing
  (with the install command), no `package.json`, fallow failed (its
  message plus `r` to retry), zero findings (a calm "clean" screen).
- First-run hint line: the five keys that matter, once per machine.
- Command palette `:` over the command table, fuzzy, with each key shown.
- Remember panel, folds, filter and compare choice per project
  (`$XDG_STATE_HOME/vallow/state.json`, Hunk's method).
- **Check:** a `createTestApp` test per state; a fresh `VALLOW_STATE`
  directory shows the hint once.

### 2. Motion (motion)
Roadmap "Motion" table, finished: row settle out (fixed) and in (new),
health gauge, panel focus border, overlay slide, confetti at zero, agent
note pulse, the ✓/✗ settle for pi hand-offs. One clock: draw only while
something moves. `VALLOW_MOTION=off` and `motion: "off"` in config show
end states at once. Nothing animates during resize.
- **Check:** each animation has a test that steps time and reads the
  frames; idle CPU under 1% measured over 60 s on a 200×60 pane
  (method: `~/dev/rex-pack/ui/scripts/measure_cpu.sh`); first frame time
  measured before and after, no worse than +20 ms.

### 3. Look (look)
- Themes as role sets: nightingale stays default; add themes derived from
  Shiki editor themes with text contrast ≥ 4.5 and sign contrast ≥ 3
  (Hunk's rules); a `terminal` theme from OSC 10/11/4 that follows
  light/dark changes.
- `theme` in config and a `T` picker (ux owns the key) with live preview.
- **Check:** a test over every theme asserts the contrast rules; no hex
  colour outside `src/ui/theme/` (an `rg` check added to verify by core).

### 4. Layout and mouse (ui)
- Width buckets: under 100 columns the panels stack over the detail;
  160 and up adds a notes column. Sticky file header in the preview;
  scrollbar that hides after 2 s.
- Mouse: click a row to select, click again to open, wheel scrolls the
  panel under the pointer, drag the divider.
- Status line keeps the mode badge and drops low-priority items whole.
- **Check:** snapshots at 80×24, 120×40, 200×60; mouse tests through
  `createTestApp`.

### 5. Review (review, read-only on code)
An independent user of Vallow. It never edits `src/`.
- Runs Vallow in Rex panes on fixture-health and two real projects
  under `~/dev`, does fixed tasks (find and fix one dead export, review
  a branch, hand a finding to pi, compare a clone), and reads the screen
  with `rex capture`.
- Breaks it with worst-case data (long paths, 2,000 findings, unicode
  names, 40×12 terminal, fallow missing), using the break-ui skill.
- Writes `docs/v2/ux/review-N.md`: each friction point with the screen
  text, the key pressed, what was expected, and the owner. Owners answer
  in REQUESTS.md. One review after each landed round.

## Order

1. Now: motion, look and review write design notes; review does its
   first pass on today's build (it only reads).
2. After the round commit: motion and look build; ui takes layout and
   mouse; ux takes the first minute.
3. Review pass 2 on the result; owners fix its findings.
4. Done when review pass 2 has no friction point rated "blocks a task"
   and verify passes.
