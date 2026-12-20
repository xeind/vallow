# ui handoff (owns src/ui/draw, src/ui/app.ts, src/main.ts)

Finished (uncommitted until core lands /tmp/vallow-commit-ui.txt):
- UX-PLAN workstream 4: layout buckets in draw/view.ts `layout()` (narrow <100 stacks the focused panel over the detail with clickable tabs; wide ≥160 adds draw/notes.ts column); mouse in app.ts `pointer()` + pure hit test draw/hit.ts (click select, click again opens via "finding.open", wheel, divider drag); sticky preview header + auto-hiding scrollbars (panel.ts drawScrollbar, app.ts `scrolling()`); status line `fitHints` keeps mode badge, drops `?`/`esc` last.
- Review-1: B1, B2 (help scrolls, `planHelp`, app.helpMaxScroll), B3 (header ⚠ + detail warnings), S6 (clone names by locations), S8 (paths wrap), P2, P8. Shebang + chmod on src/main.ts.
- Tests: src/ui/draw/view.test.ts, snapshots in testdata/screens (40x12, 80x24, 120x40, 200x60); `UPDATE_SNAPSHOTS=1` rewrites; tests await `ancestryIdle()` before reading the screen.

In progress: nothing half-done.

Next 3 steps:
1. Apply look's four [look → ui] requests in REQUESTS.md once look posts its exports (paintGround in view.ts, currentSyntax/themeVersion in code.ts, onColor for badge text in list.ts/detail.ts, terminal probe in app.ts/main.ts).
2. Review-1 leftovers owned by ui: S1 draw the `a` action menu beside the row, P3 one space before the border with 4-digit chip counts, P4 left-cut names in narrow lists, P6 compare aligned by content.
3. Live checks in Rex: 40x12 and ≥160 columns (only tested so far), then the pi delegation run on a copy of fixture-health (`p` on a finding, rex capture).

Waiting on:
- [ui → agent-api] delegate.ts prompt names bare `vallow` (Go v1 is on PATH); blocks the live pi run unless v2 is `npm link`ed first.
- [look → ui] requests above need look's exports first.
- Motion now owns src/ui/motion (flash.ts, wave.ts, fixed.ts are used by app.ts/list.ts/chrome.ts).
