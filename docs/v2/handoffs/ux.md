# ux handoff (2026-12-20)

Owns src/ui/state.ts, commands.ts, keys.ts, flows/, src/config/. Read
docs/v2/PLAN.md, UX-PLAN.md, REQUESTS.md first. Tests: src/ui/commands.test.ts
(harness presses keys via createTestApp), flows/*.test.ts, config/*.test.ts.

Finished (commit file /tmp/vallow-commit-ux.txt; verify passed, 235 tests):
- UX-PLAN workstream 1 logic: firstScreen() states, state.json (startView,
  rememberView, first-run hint once), `:` palette, `T` picker via Ctx.themes,
  config keys theme + motion.
- review-1 items: B2 help scroll keys, S3, S4 one vallow-diff pane, S5, P1, P5, P7.
- Earlier: command table, agent focus (b n ]n [n), i d p P c . , keys.

In progress: none in code. ui has not drawn workstream 1 yet.

Next 3 steps:
1. When ui wires it, check the real screens: first-run hint, firstScreen in
   Detail, palette and T overlays (rex capture in a pane on fixture-health).
2. Try `d` twice in a real Rex pane (only tested with a fake runner).
3. Answer review pass 2 friction points for ux in REQUESTS.md.

Waiting on:
- [ux → ui] workstream 1 wiring (REQUESTS.md, last ux → ui line): startView,
  ctx.statePath, hintEntries, firstScreen, palette/themes overlays,
  app.helpMaxScroll, introducedOnly badge.
- ui/look: fill Ctx.themes from look's themeNames()/setTheme.
- core/ui: header "fixed" count still counts a suppress (review P1).
