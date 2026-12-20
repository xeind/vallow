# ux handoff (2026-12-20, wave 3)

Owns src/ui/state.ts, commands.ts, keys.ts, flows/, src/config/. Read
docs/v2/PLAN.md, UX-PLAN.md, briefs/wave3-comments.md, REQUESTS.md first.
Tests: src/ui/commands.test.ts (createTestApp harness), flows/*.test.ts,
config/*.test.ts.

Finished:
- Landed: Command.agent (6db3202); review-2 C2/P1 toast by fixedIds.
- Waiting for merge (/tmp/vallow-commit-ux.txt, verify passed, 268 tests):
  wave3 Step 0, agy B1 (commands run synchronously; live check: `:dupes`
  burst wrote nothing, started no pi), S1 (app.interrupt = ctrl+c in every
  mode, merged into help's quit row), S2 (pending ]/[ expires after
  KEY_SEQUENCE_MS 1000), S3 (keepTheme saves the highlighted name; toast
  when Ctx.themes.pinned).

In progress: none in code. The loop shapes are posted in REQUESTS.md
([ux → ui, agent-api] wave3 loop): composer, drafts, thread mode (`t`),
keys m t j k r x R esc, `A` agents picker with remembered pane.

Next steps (after core merges Step 0):
1. state.ts: composer, drafts, thread, agentPicker fields; threadNotes().
2. commands.ts: m, t, thread-mode j/k/r/x/R/esc, composer text entry
   (enter = newline, ctrl+s save, esc keep draft), A picker (A A sends),
   agentPane in state.json per project. Key tests for each.
3. Post ready to merge.

Waiting on:
- core: merge Step 0.
- ui: themes.pinned from config.theme; drawing composer/thread/picker.
- agent-api: listAgentPanes, sendComments, commentsPrompt; S6 Command.agent.
- review: S3b pane size.
