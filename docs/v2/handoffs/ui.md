# ui handoff (owns src/ui/draw, src/ui/app.ts, src/main.ts)

Finished (uncommitted until core lands /tmp/vallow-commit-ui.txt):
- look's four requests: paintGround first in view(); code.ts loads currentSyntax() and keys its cache by themeVersion(); badges use onColor; runVallow awaits probeAtStart, applies config/state theme, runs createPaletteWatcher (focus-in, resize, reply keys). `themeControl()` in app.ts feeds ctx.themes for T.
- motion wired: one createMotion in vallowApp (AppDeps.motion), begin() first in view(), call sites (4)-(11) in chrome.ts and list.ts; leaving rows push rows down; ghosts read handOff. view.test.ts runs motion "off" except the flash and hand-off tests.
- ux workstream 1 drawn: startView/statePath, hint keys lead the footer, firstScreen in Detail (detail.ts drawFirst), `:` palette and `T` picker (draw/chooser.ts), "listing introduced/all" in the header.
- Review: S1 action menu under the row (chooser.ts drawMenu), P3 chips keep a space before the border, P4 truncatePath keeps the file name and extension, P6 compare matches lines by whitespace-free shape (compare.ts alignedRows), review-2 C1 and C2 (degraded empty list).
- `vallow mcp` in main.ts; one vallowAgent passed to every runApp. Measured: `vallow mcp` snapshot returns the running TUI's screen.

In progress: nothing half-done.

Next 3 steps:
1. Wait for core's merge; then review pass 2 findings for ui.
2. firstScreen on a degraded run: ux's change (request posted); ui then shows the warnings in Detail.
3. Live check at ≥160 columns in a real Rex window (`rex run` windows open at 80×24 here; tests cover 200×60).

Waiting on:
- [ui → agent-api] delegate.ts prompt names bare `vallow` (Go v1 is on PATH); blocks the live pi run unless v2 is `npm link`ed first.
- [ui → ux] firstScreen "clean" on a degraded run.
- motion may now delete WAVE_TICK_MS and the default clocks in fixed.ts and flash.ts (ui no longer uses them).
