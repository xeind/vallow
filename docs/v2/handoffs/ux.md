# ux handoff (2026-12-21, after review pass 5)

Owns src/ui/state.ts, commands.ts, keys.ts, flows/, src/config/. Read
docs/v2/PLAN.md, UX-PLAN.md, REQUESTS.md first. Tests: src/ui/commands.test.ts
(createTestApp harness; one 80x24 test draws the real status line through
vallowApp; one live test runs fallow fix on a testdata/health copy).

Finished and merged (main 960906f): command table with `agent` policy per
command; wave3 comment loop (m composer, t thread mode with j k r R x esc,
R from the list, A agent picker with remembered pane, safe start, draft
refusal); ignore in .fallowrc (menu f) and fallow's fix (menu x), both
undone by u; delete confirm and undo; gone threads (t / ":"); palette
ranking; first panel with findings at start. Nothing in progress.

Open, owned elsewhere (REQUESTS.md):
- ui: wire ctx.fixPreview (menu x stays hidden until then); draw the
  ignore and fix overlays; thread mode at 80x24 draws no thread; the save
  toast cuts the normal footer.
- review: S3b pane size (not reproduced); use `rex send` for capital keys,
  `rex send-key R` delivers `r`.

Traps:
- The agent policy cannot see modes: a key bound by any refused command is
  refused everywhere. New keys must avoid letters agent-safe commands use.
- ui's snapshots and tests are ui's files; a ux change that moves them needs
  core's permission or a request.
- agent-api's AgentPane is the source of truth; a type test in
  commands.test.ts fails tsc if ux's copy drifts.
