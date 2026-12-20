# ux handoff (2026-12-20, second session)

Owns src/ui/state.ts, commands.ts, keys.ts, flows/, src/config/. Read
docs/v2/PLAN.md, UX-PLAN.md, REQUESTS.md first. Tests: src/ui/commands.test.ts
(harness presses keys via createTestApp), flows/*.test.ts, config/*.test.ts.

Finished:
- Landed in 70097ef: workstream 1 logic (firstScreen, state.json, `:` palette,
  `T` picker, config keys theme + motion), review-1 ux items.
- Landed in 6db3202: `Command.agent: "safe" | { refused }` on all 63 commands.
- Ready to merge (/tmp/vallow-commit-ux.txt, verify passed, 250 tests):
  review-2 C2 + P1 in ux. runEngine's toast counts fixes from fixedIds
  (new since the previous run) and new findings by id; a degraded run says
  "analysis incomplete". s/u dispatch suppressed/unsuppressed (SuppressEdit
  carries findingId). firstScreen returns undefined on a degraded run.
- review-2 S3b: not reproduced at 80×24; regression test added; asked
  review for the pane size in REQUESTS.md.
- `d` twice checked in a real Rex pane (`node src/main.ts --base be19226`
  on this worktree): one vallow-diff pane at a time, the second shows the
  next file; closing the pane by hand, then `d`, opens a new one with no
  error toast.

In progress: none.

Next steps:
1. When ui wires workstream 1, check the real screens: first-run hint,
   firstScreen in Detail, palette and T overlays (rex capture on fixture-health).
2. S3b: retry with review's pane size once they answer.
3. Optional: a "warning" toast tone for the degraded re-run (needs ui to
   add it to TOAST_ROLE and TOAST_MS first; today it uses "info").

Waiting on:
- core: merge v2/ux (posted `[ux → core] ready to merge`).
- [ux → ui] workstream 1 wiring (REQUESTS.md): startView, ctx.statePath,
  hintEntries, firstScreen, palette/themes overlays, app.helpMaxScroll,
  introducedOnly badge.
- ui/look: fill Ctx.themes from look's themeNames()/setTheme.
- agent-api: switch agentPolicy to `c.agent` and delete its two lists.
- core/ui: header "fixed" count still counts a suppress (review P1).
