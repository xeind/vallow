# Handoff: look (UX-PLAN workstream 3), 2026-12-20

Read first: docs/v2/ux/look.md (design, measurements, status), /Users/xein/dev/vallow/docs/v2/REQUESTS.md `[look → …]` lines.

## Landed
- ca4013d theme: derive role sets from Shiki and terminal palettes (roles, contrast, derive, catalog,
  shiki_catalog, terminal, nightingale, syntax, themes.test.ts).

## Finished (uncommitted on v2/look; commit text in /tmp/vallow-commit-look.txt, needs approval)
- derive.ts: areas chosen as a triple, AREA_DISTANCE 0.1 (nord no longer draws two blue tabs);
  dimOf keeps dim weaker than text and 0.1 apart where 4.5:1 leaves room (12 themes had dim = text).
- themes.test.ts: 10 tests; fails dim stronger than text, dim = text with room to fade, nord areas < 0.1.
- scratch/look/preview_theme.ts (mock screen from real roles), measure_separation.ts.
- terminal.ts: a probe timeout inside a reply waits for its end (wave3 Step 0, S7); 2 tests with a fake
  terminal. S7 did not reproduce on 1252aa6 (scratch/look/first_frame_session.sh, probe_leak.sh).
- verify.sh passes. Posted `[look → core] ready to merge`; stop editing until core answers.
- wave3 loop: look has no part in it.

## How to look at a theme without ui
`rex split --keep-open -- node scratch/look/preview_theme.ts nord github-light`, then
`rex capture -b <id> --format=html`, wrap in a body with a dark ground, and screenshot with
`"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --screenshot=… file://…`.
Close the pane with `rex block close <id>`.

## Wave 3 comment parts (2026-12-21)
- `noteUser` role (roles.ts, nightingale #d27e99, derive.ts pickNoteUser/noteScore/NOTE_RULES), `signOn` for
  badges on the selected row, `hueDistance`/`chroma`/`turnHue` in contrast.ts. Design: look.md "Comment parts".
- Probe tests now drive mock timers (core measured 5 fails in 15 on the real-timer test); 30/30 under load.
- Asked ui in REQUESTS.md to draw with them; look waits on that to see them in real draw/.

## Next 3 steps
1. When ui lands paintGround + currentSyntax + badges + probe wiring: run Vallow in a Rex pane with
   nord, github-light, ayu-light and terminal; capture; fix any role that reads badly in real draw/.
2. Then `T`: arrow through ten themes, check live preview and Esc restore (look.md check 6).
3. Open: four low-contrast themes (solarized ×2, everforest-light, material-theme-lighter) keep
   dim = text; raising their text contrast would make room, but changes their look. Decide on screen.

## Open requests I wait on (REQUESTS.md)
- [look → ui] four lines: view.ts paintGround, code.ts currentSyntax + themeVersion cache, list.ts/detail.ts
  badge fg onColor, app.ts/main.ts probeAtStart + createPaletteWatcher. None wired at efb8252.
- ux's theme key and `T` picker: DONE (ui must fill ctx.themes).
