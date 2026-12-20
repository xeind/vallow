# ux handoff (2026-12-21, wave 3)

Owns src/ui/state.ts, commands.ts, keys.ts, flows/, src/config/. Read
docs/v2/PLAN.md, UX-PLAN.md, briefs/wave3-comments.md, REQUESTS.md first.
Tests: src/ui/commands.test.ts (createTestApp harness), flows/*.test.ts,
config/*.test.ts.

Finished:
- Landed: Command.agent; review-2 C2/P1; wave3 Step 0 (agy B1 S1 S2 S3).
- Uncommitted, commit file /tmp/vallow-commit-ux.txt: wave3 loop keys
  (m composer, t thread mode with j k r R x esc, A agent picker with
  remembered pane) and the ignore key (menu f, overlay "ignore", u undoes;
  checked live on a fixture copy). 10 new key tests, all pass.

Posted `[ux → core] ready to merge` (verify passed, 317 tests) after
core's one-time permission to edit agent.test.ts (z as the free key),
view.test.ts (typed A picker start view) and ui's snapshots help-80x24,
composer-80x24, composer-200x60, agents-120x40 (footer follows the real
modes). AgentEntry carries `label` and `detail` for ui's drawing; ui can
delete src/ui/draw/loop_stub.ts.

Decisions: r replies only in thread mode (approved). The ignore key is
`f` in the menu, because the agent policy is mode-blind and `i` is the
safe introduced-only toggle. composer.newline/erase are agent-safe (view
only; m and ctrl+s are refused). `m` has no footer slot: a footer change
broke six ui snapshots; help and the first-run hint list it.

Next steps:
1. When ui draws the composer, thread, picker and ignore overlay, check
   them in a Rex pane on a fixture copy.
2. When agent-api exports listAgentPanes/sendComments/commentsPrompt and
   ui wires Ctx.agents, try A against a real agy/pi pane.
3. S3b: retry with review's pane size once they answer.

Waiting on: ui (snapshot, drawing, themes.pinned, Ctx.agents), agent-api
(test key, pane functions), review (S3b).
