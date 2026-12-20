# ux handoff (2026-12-20, second session)

Owns src/ui/state.ts, commands.ts, keys.ts, flows/, src/config/. Read
docs/v2/PLAN.md, UX-PLAN.md, REQUESTS.md first. Tests: src/ui/commands.test.ts
(harness presses keys via createTestApp), flows/*.test.ts, config/*.test.ts.

Finished:
- Landed in 70097ef: workstream 1 logic (firstScreen, state.json, `:` palette,
  `T` picker, config keys theme + motion), review-1 ux items.
- Ready to merge (/tmp/vallow-commit-ux.txt, verify passed, 235 tests):
  `Command.agent: "safe" | { refused }` on all 63 commands, matching
  agent-api's lists exactly (checked by script). REQUESTS line marked DONE.
- `d` twice checked in a real Rex pane (`node src/main.ts --base be19226`
  on this worktree): one vallow-diff pane at a time, the second shows the
  next file; closing the pane by hand, then `d`, opens a new one with no
  error toast.

In progress: none.

Next steps:
1. When ui wires workstream 1, check the real screens: first-run hint,
   firstScreen in Detail, palette and T overlays (rex capture on fixture-health).
2. Answer review pass 2 friction points for ux in REQUESTS.md.

Waiting on:
- core: merge v2/ux (posted `[ux → core] ready to merge`).
- [ux → ui] workstream 1 wiring (REQUESTS.md): startView, ctx.statePath,
  hintEntries, firstScreen, palette/themes overlays, app.helpMaxScroll,
  introducedOnly badge.
- ui/look: fill Ctx.themes from look's themeNames()/setTheme.
- agent-api: switch agentPolicy to `c.agent` and delete its two lists.
- core/ui: header "fixed" count still counts a suppress (review P1).
