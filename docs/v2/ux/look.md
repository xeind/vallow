# Look: themes as role sets

Workstream 3 of `UX-PLAN.md`. Owner: look (`src/ui/theme/`). Designed
2026-12-20 before the round commit; built after it. The theme side is
done and tested; the draw, key and config wiring waits on ui and ux
("Requests" at the end).

Goal: any of 67 themes (nightingale, 65 Shiki editor themes, `terminal`)
draws every screen readably. A test proves the contrast rules for each one.
Switching themes is instant and previews live.

## What existed before (measured)

- `src/ui/theme/roles.ts` holds one `Palette` (nightingale, from Go v1) and
  `palette = nightingale`, a constant. `syntax.ts` builds the code
  preview's TextMate theme from the palette's syntax roles.
- Readers: `draw/list.ts`, `detail.ts`, `chrome.ts`, `code.ts`,
  `compare.ts`, `panel.ts`, `view.ts` (`ink`, `palette`, `mix`,
  `areaColor`, `identity`, `markColor`, `severityColor`), and
  `view.test.ts` (asserts cells against `nightingale.*`).
- No hex colour sits outside `src/ui/theme/` in `src/` today
  (`rg '#[0-9a-fA-F]{6}\b' src --glob '!src/ui/theme/**' --glob '!**/testdata/**'`
  finds none). The `rg` check core adds to verify only has to keep it so.
- **No theme paints a background.** Every cell without a `bg` shows the
  terminal's own ground. Nightingale was picked for a dark ground near its
  editor's `#181616`. A light Shiki theme on a dark terminal would draw dark
  text on black, so derived themes must paint their ground.
- `identity` (clone colours) is an array built at module load, and
  `code.ts` caches coloured tokens per file. Both hold old colours after a
  switch unless the switch resets them.

Nightingale against `#181616`, its editor ground (measured, WCAG ratio):
text 12.4, dim 5.85, accent 7.39, keyword 5.72, tag 6.23, bad 4.58, area
colours ≥ 5.72, onSelection on selection 7.72, comment 3.67, faint 1.49,
surface 1.26, selection 1.61. It passes every rule below as it stands.
One draw site fails: mark badges draw `surface` text on the tone, and
`#2a2a2a` on `bad` is 3.65. `onColor()` below fixes that (4.58).

## Roles

Code names roles; a theme fills them. The current names stay, so `draw/`
changes only where this note says.

| Role | Used for | Rule |
| --- | --- | --- |
| `background` | **new.** The ground: painted when `ground` is `"paint"`, else the contrast reference only | — |
| `text` | body text | ≥ 4.5 on background and on surface |
| `dim` | secondary text, counts, paths | ≥ 4.5 on background and on surface |
| `faint` | borders at rest, gutters, ghost rows | ≥ 1.35 on background |
| `surface` | raised rows, stats table, keycaps, tints' base | ≥ 1.12 on background |
| `selection` | selected row in the focused panel | ≥ 1.3 on background |
| `onSelection` | text on selection | ≥ 4.5 on selection |
| `accent` | focus, headers, the hit line | ≥ 4.5 on background |
| `good` `warn` `bad` | status text and signs | ≥ 4.5 on background |
| `keyword` `string` `func` `tag` `constant` | syntax scale; also the clone identity colours, drawn as row text | ≥ 4.5 on background |
| `comment` | code comments | ≥ 3 on background |
| `areaDead` `areaDupes` `areaHealth` | panel identity: borders and tab titles | ≥ 4.5 on background; derived themes: the three and `bad` pairwise ≥ 0.06 apart in OKLab |
| `noteUser` | **new (wave 3).** the user's comments: `✎N`, "✎ you", the thread bar, the composer frame, "✎ 3 open" | ≥ 4.5 on background, ≥ 3 on surface; `noteScore` ≥ 0.8 (see "Comment parts") |

A theme also carries:

```ts
interface Theme {
  name: string            // "nightingale", "nord", "terminal"
  kind: "dark" | "light"
  ground: "paint" | "terminal"  // paint background, or leave the terminal's
  palette: Palette        // the roles above
  identity: string[]      // clone colours; derived themes: pairwise ≥ 0.06 apart, 2 to 5 of them
  syntax: SyntaxTheme     // TextMate theme for the code preview, rescued
}
```

`ground` is `"terminal"` for nightingale (Go v1 parity; snapshots keep
their bytes) and for `terminal`. Shiki themes use `"paint"`.

New helpers, all in `roles.ts`:

- `onColor(c)`: `background` or `text`, whichever reads better on `c`.
  Badges and mark labels use it instead of `surface` (ui request 3).
- `setTheme(theme)`: swaps `palette`, `identity` and the syntax theme, and
  bumps `themeVersion()` so caches can tell.
- `currentTheme()`, `currentSyntax()` (the code preview's TextMate theme,
  its name unique per theme: `vallow`, `vallow-nord`, `vallow-terminal`).
- `paintGround(frame)`: fills the frame with `background` when `ground` is
  `"paint"`.
- `ink()` puts `bg: background` on a style that names none when `ground`
  is `"paint"`, so text never punches a hole to the terminal's ground.

`palette` and `identity` are objects `setTheme` changes in place
(`Object.assign`, `splice`), so `palette.x` read at draw time follows a
switch and no reader changes. In-place mutation over `export let`: it
works the same under any compiler, scriptc included (inferred).

### Distinct colours (added while building)

Contrast alone let nord give Dead Code and Dupes the same border
(`#81a1c1`: its keyword and constant are one colour) and repeat four of
five clone colours (measured). Derived themes now pick each area from a
candidate list, taking the first that is ≥ 0.06 from `bad` and the areas
already picked; clone colours are the first five syntax and status roles
pairwise ≥ 0.06 apart. 0.06 sits between nightingale's func and tag
(0.046, hard to tell apart) and nord's keyword and func (0.085). Result:
64 themes get five clone colours, rose-pine-dawn four (measured).
Nightingale keeps Go v1's list and is exempt.

Seen on screen (`scratch/look/preview_theme.ts`, captured from a Rex pane
as HTML), 0.06 still let nord's Dead Code (`#81a1c1`) and Dupes
(`#88c0d0`), 0.085 apart, read as one blue. Areas now aim for
`AREA_DISTANCE` 0.1 and are chosen as a triple: the first in preference
order with all three and `bad` 0.1 apart, else the triple with the widest
closest pair. Picking one at a time let Dead Code take the blue and left
Dupes only a second blue. Nord now draws yellow, blue and green. Six narrow
palettes stay under 0.1, the lowest kanagawa-dragon at 0.080; the tested
floor stays 0.06 (`scratch/look/measure_separation.ts`).

`dim` had the same fault: 12 themes set `descriptionForeground` to the
foreground, so `dim` equalled `text` (catppuccin, one-dark-pro, kanagawa),
and material-theme-lighter's `dim` had more contrast than its text. `dim`
now keeps the theme's colour only when it is weaker than `text` and
`DIM_DISTANCE` 0.1 from it; otherwise it fades `text` toward the ground
(at most 40 %) as far as 4.5:1 on background and surface allows. Four
themes whose text sits at 5.1–5.3:1 have no room and keep `dim` = `text`:
solarized-dark, solarized-light, everforest-light, material-theme-lighter.
The test fails a theme whose `dim` outshines `text`, or equals it while a
5 % fade would still pass 4.5.

### Comment parts (wave 3)

The comment loop (`briefs/wave3-comments.md`) needs one new role. Every
other part reuses a role that already means the same thing:

| Part | Roles |
| --- | --- |
| `✎N` badge, "✎ you", the user's thread bar, "✎ 3 open" | `noteUser` |
| `◆N` badge, "◆ agy", the agent's thread bar | `accent` (as today) |
| composer | ground `surface`, frame and title `noteUser`, text `text`, caret `accent`, hint and empty lines `dim` |
| resolved thread | `✓` in `good`, the whole thread in `dim` (author marks too) |
| any badge on the selected row | `signOn(colour, palette.selection)` |

User notes drew in `warn` until now, so a comment read as a warning.
`noteUser` is picked per theme from keyword, tag, constant, string, func,
then nightingale's pink, then the accent turned round the hue circle: the
first whose `noteScore` reaches 1. `NOTE_RULES` (derive.ts): hue ≥ 0.08
from the accent, because ✒ and ◆ sit side by side and github-light's navy
read as its blue by lightness alone; ≥ 0.1 from each status in OKLab, and
≥ 0.03 in hue, because gruvbox's yellow was 0.11 from its warn but one
hue. `hueDistance` is the chord between hues at the smaller chroma, so
lightness and chroma do not count; against a grey (chroma < 0.03, as
min-light's accent) only `distance` counts. Nightingale's value is
`#d27e99`, kanagawa's sakura pink (6.17:1 on its ground).

Measured over the 67 themes and Rex's palette: 66 reach 1. Rex's
`terminal` theme scores 0.83 with its magenta `#b294bb` beside the blue
accent, the best its ANSI colours allow; the test floor is 0.8.

Selected rows: badges in plain colour fall under 3:1 on the selection in
13 of 67 themes, `◆` included (nord's accent is 1.00:1 on its cyan
selection; `scratch/look/measure_badges.ts`). `signOn(c, ground)` gives the
colour when it keeps 3:1, else a filled chip, `onColor(c)` on `c`. The test
checks it for accent, good, warn, bad and noteUser on every selection.

Seen on screen with `scratch/look/preview_theme.ts` (now with badges, a
thread, a resolved thread, the composer and the status count) for
nightingale, nord, rose-pine-dawn, monokai, github-light,
gruvbox-dark-medium, min-light and `terminal`.

## From a Shiki theme to roles

Source: `@shikijs/themes@4.6.1`, already a dependency: 65 themes, 44 dark
and 21 light (measured). A theme's `colors` are VS Code workbench keys;
`tokenColors` are TextMate scopes. A colour with alpha (`#rrggbbaa`) is
flattened onto `background` first.

| Role | First key present, in order | Fallback |
| --- | --- | --- |
| background | `editor.background` | `#1e1e1e` dark, `#ffffff` light |
| text | `editor.foreground`, theme `fg` | `#d4d4d4` / `#000000` |
| dim | `descriptionForeground`, `editorLineNumber.activeForeground` | text mixed 40% toward background |
| faint | `panel.border`, `editorGroup.border` | text mixed 82% toward background |
| surface | `editorWidget.background`, `sideBar.background` | background stepped toward text until ≥ 1.12 |
| selection | `list.activeSelectionBackground`, `editor.selectionBackground` | background mixed toward accent until ≥ 1.3 |
| onSelection | `list.activeSelectionForeground` | text |
| accent | first of `textLink.foreground`, `button.background`, function scope, `focusBorder` that is ≥ 3 on background | function scope |
| good / warn / bad | `terminal.ansiGreen` / `ansiYellow` / `ansiRed`, then `gitDecoration.addedResourceForeground` / `editorWarning.foreground` / `editorError.foreground` | string / `constant.numeric` / `invalid` scope, then fixed GitHub-like hexes per kind |
| keyword | scope `keyword.control`, `keyword`, `storage.type` | accent |
| string | `string.quoted`, `string` | good |
| func | `entity.name.function` | accent |
| tag | `entity.name.tag`, `entity.name.type` | func |
| constant | `constant.numeric`, `constant.language` | warn |
| comment | `comment` | dim |
| areaHealth | good, string, tag, func | first distinct (above) |
| areaDead | constant, warn, tag, accent, string | first distinct |
| areaDupes | keyword, func, tag, accent, constant, string | first distinct |

Scope matching: a selector matches a scope when equal to it or a dot
prefix of it (`keyword` matches `keyword.control`); the longest match wins.

`focusBorder` comes last for accent because many themes set it near the
ground: in a first prototype, where it came first, accent needed a rescue in
49 of 65 themes, many at ratio 1.0–1.4 (measured with a throwaway prototype, since replaced by `derive.ts`).

### Rescue

When a role misses its rule, move its OKLCH lightness away from the ground
in 0.01 steps, keeping hue and chroma, until it passes on every ground it
sits on (ui-craft color-depth §5); white or black when nothing between
passes. Separation rules (surface, selection, faint) step the same way.
Rescue never changes `background`; `text` moves like any other role when
it fails (2 themes: material-theme-lighter 2.5, solarized-light 4.1).
Grounds settle first: surface and selection, then what sits on them.

How much rescue the 65 themes need (measured, prototype with the order
above, sRGB mixing, statuses at ≥ 3): 14 need none; selection is too flat
in 38, dim fails in 24, warn in 23, good in 18, tag in 17, accent in 15,
func and string in 15, keyword in 13, bad in 12, constant in 10,
onSelection in 8, text in 2. Light themes need the most: ayu-light,
snazzy-light and solarized-light move nearly every role. The build holds
statuses at 4.5, so it moves more than these counts.

A side effect, accepted: on a mid-dark ground dim must still reach 4.5 on
surface, which brings it close to text. Nord's dim is `#c7cdd8` against
text `#d8dee9` (measured).

### Code preview

`syntax` is the source theme's own `tokenColors`, each foreground
rescued: ≥ 4.5 on background, ≥ 3 for `comment` scopes. Code keeps the
editor theme's look (Hunk's method), and nightingale keeps the scale-built
theme it has now. Token backgrounds are dropped so the ground shows.
`code.ts` must load `currentSyntax()` into its highlighter and drop its
token cache when `themeVersion()` changes (ui request 2).

## The `terminal` theme

Its colours are the terminal's own, read with OSC queries and turned into
the same roles, so the contrast test covers it with recorded palettes.

| Role | From |
| --- | --- |
| background | OSC 11; else ANSI 0 (inferred: most schemes set ANSI 0 to the ground) |
| text | OSC 10; else ANSI 7 |
| accent, func | ANSI 4 (blue) |
| good, string | ANSI 2 |
| warn, constant | ANSI 3 |
| bad | ANSI 1 |
| keyword | ANSI 5 |
| tag | ANSI 6 |
| comment | ANSI 8 |
| dim / faint / surface / selection | text and accent mixed toward background, then the separation rules |
| areas | picked as for Shiki themes: usually health ANSI 2, dead ANSI 3, dupes ANSI 5 |

Then the same rescue. `ground` is `"terminal"`. A missing slot takes
nightingale's colour for that role.

### The probe

At start, always (so `terminal` is ready in the picker; it costs 3–9 ms
in Rex), Vallow writes `OSC 10 ?`,
`OSC 11 ?`, `OSC 4;0..15 ?` and DA1 (`CSI c`) before `runApp`, reads raw
stdin until the DA1 answer or 150 ms, then hands stdin to tui. DA1 fences
the reply: a terminal that ignores OSC still answers DA1, so the wait ends
early instead of timing out (Hunk's method).

Measured in Rex (`TERM_PROGRAM=rex`, `scratch/look/probe_palette.mjs` in a
split pane, two runs): all 16 OSC 4 colours and DA1 arrive in 3–9 ms.
**Rex does not answer OSC 10 or OSC 11**, in BEL or ST form. In Rex the
fallbacks above apply: ground `#1d1f21` (ANSI 0), text `#c5c8c6`
(ANSI 7). Rex answers `DECRQM ?2031` with `2` (known, off).

When nothing but DA1 arrives, or 150 ms pass, `loadTheme("terminal")`
returns undefined: the config falls back to nightingale and a toast says
"terminal colours unknown". Keys typed during the probe are lost.

Replies that arrive after the probe stops reach tui. Whole ones are safe:
tui reads an OSC answer as a `reply` key (the watcher takes it or it is
dropped) and drops the DA1 answer. A reply cut in two by the timeout was
not safe: its tail (`cc/6666/6666`) would reach tui as typed keys, and
`2` focuses Dupes. A timeout inside a reply now waits up to 150 ms more
for that reply's end (tested with a fake terminal in themes.test.ts).

review-agy-1 S7 (first frame focused Dupes) suspected this. Measured on
1252aa6 in fresh detached Rex sessions: 9 starts of
`scratch/look/first_frame_session.sh` and 6 split-pane starts all opened on
Dead Code, group 0; 9 runs of `scratch/look/probe_leak.sh` answered in
4–18 ms with nothing arriving in the second after. S7 did not reproduce,
and its own note that `?` showed Dead Code, group 0, does not fit leaked
keys, which would have moved the view for good. The cut-reply gap is closed
anyway; S7 stays open for review to re-check.

### Following light and dark changes

- tui drops every `CSI ?…` sequence (`csiKey`, keys.ts:336), so mode 2031
  notices (`CSI ?997;1n`) never reach Vallow. Measured from source; an ask
  for tui, not something look can fix.
- tui passes `focus` to `onFocusChange(true)`, and OSC replies reach the
  app's `keys` as `reply` keys (app.ts:730, 868).
- So the live watcher re-probes on focus-in and on resize, debounced by
  100 ms, with one probe in flight at a time. It writes the queries with
  `process.stdout.write` between frames; tui writes a frame in one tick,
  so the bytes do not interleave (inferred from app.ts:1137–1167). tui
  drops the DA1 answer too, so a probe ends on OSC 4;15, the last answer
  asked for, or after 150 ms. Replies go through `parseReply`, the same
  parser the start probe uses. When the palette changed and `terminal` is
  on, it calls `setTheme` and `changed()` (the app redraws).

## Which themes ship

All 67: nightingale (the default), the 65 Shiki themes under their Shiki
names, and `terminal`. The Shiki JSON is already in `node_modules` (1.8 MB)
and loads only when chosen or previewed.

`@shikijs/themes` exports only `themeNames`; each theme is a subpath
(`@shikijs/themes/nord`). A computed `import()` breaks scriptc (PLAN.md,
known traps), so `src/ui/theme/catalog.ts` lists 65 literal
`() => import("@shikijs/themes/<name>")` entries, with each theme's kind,
in `shiki_catalog.ts`, generated by `scratch/look/generate_catalog.mjs`.
A test checks that the list equals `themeNames` and the kinds match.

Load cost (measured, `scratch/look/measure_load.ts`, two runs): 2–6 ms
cold per theme, 0.01 ms cached; all 65 in 145 ms. A picker preview fits
in a frame.

On a terminal without truecolor, tui lowers hex to the nearest colour it
has (inferred). `terminal` suits those terminals best; the picker says so
when `COLORTERM` is not `truecolor`.

## Picker and config (ux owns them)

- Config: `"theme": "nord"`, checked against `themeNames`; an unknown
  name becomes a config issue toast and nightingale.
- `T` opens a list of themes, dark first, then light (`themeKind(name)`),
  with `terminal` at the top and the current one marked. Moving the
  cursor calls `setTheme(await loadTheme(name))` (live preview); `Enter` keeps it; `Esc` restores the theme
  the picker opened with. The choice is saved with the other remembered
  choices (`state.json`), and config wins when set.

## Files (look)

| File | Holds |
| --- | --- |
| `roles.ts` | `Palette`, `Theme`, `nightingaleTheme`, live `palette` / `identity`, `setTheme`, `currentTheme`, `currentSyntax`, `themeVersion`, `paintGround`, `ink`, `onColor`, the existing helpers |
| `nightingale.ts` | the nightingale palette, apart so `syntax.ts` and `roles.ts` do not import each other |
| `contrast.ts` | `parseHex`, `mixHex`, `ratio`, `isDark`, `distance` (OKLab), `rescue(fg, grounds, min)` |
| `derive.ts` | `fromShiki(json, name)`, `fromTerminal(colors)`, `MIN_DISTANCE` |
| `catalog.ts` | `themeNames`, `themeKind(name)`, `loadTheme(name)` |
| `shiki_catalog.ts` | generated: the 65 literal imports |
| `terminal.ts` | `PALETTE_QUERY`, `parseReply`, `probeAtStart`, `terminalColors`, `createPaletteWatcher` |
| `syntax.ts` | nightingale's built syntax theme (`syntaxTheme`, kept for `code.ts` until it moves to `currentSyntax()`), `rescueSyntax` |
| `themes.test.ts` | the checks below |

## Checks (finish condition, workstream 3)

1. `themes.test.ts` loads every theme (`terminal` from four palettes:
   Rex's recorded one, xterm light, solarized light, and silence) and
   asserts every rule in the Roles table, the distinct-colour rule,
   `onColor` ≥ 4.5 on each status, area and mark colour, and every code
   token ≥ 4.5 (comments ≥ 3). A broken palette must fail it.
2. Nightingale's palette is byte-for-byte what it is today; the existing
   snapshot tests pass unchanged.
3. `catalog.ts` names equal `@shikijs/themes` `themeNames`.
4. `parseReply` parses BEL and ST endings, 4- and 2-digit `rgb:` channels,
   and ignores unrelated replies.
5. The `rg` hex check (core) passes.
6. Live: in a Rex pane, `T`, arrow through ten themes and watch the
   preview; set `"theme": "terminal"` and check the Rex palette. Capture
   both with `rex capture`.

## Status, 2026-12-20

- Checks 1–4: pass (`node --test src/ui/theme/themes.test.ts`, 14 tests).
  The whole suite on HEAD with these files laid over it: tsc clean,
  0 failures.
- Check 5: passes today; waits on core adding it to verify.
- Check 6: not done. It needs the ui and ux requests below (ux's `T`
  is done; ui has wired none of its four lines at efb8252).
- Seen on screen without ui: a scratch mock screen drawn from the real
  roles, for terminal (Rex palette), nightingale, nord, github-light,
  ayu-light, catppuccin-mocha, one-dark-pro, kanagawa-dragon and
  solarized-light. It led to the area and `dim` fixes above. Open: `faint`
  text on the selected row vanishes in every theme, nightingale included;
  that is a draw choice if `draw/` ever puts `faint` text there.

## Requests this design makes

Posted in `REQUESTS.md` as `[look → …]`:

1. ui, `draw/view.ts`: paint the whole frame with `paintGround(frame)`
   first; a no-op when `ground` is `"terminal"`.
2. ui, `draw/code.ts`: load `currentSyntax()` into the highlighter and
   key the source cache by `themeVersion()`.
3. ui, `draw/list.ts:128`, `draw/detail.ts:101`: badge text uses
   `onColor(tone)` instead of `palette.surface`.
4. ui, `app.ts` / `main.ts`: `await probeAtStart()` before `runApp`;
   create the watcher, pass `onFocusChange`, re-probe on resize and route
   `reply` keys to it.
5. ux, `src/config/`, `commands.ts`: the `theme` key and the `T` picker as
   above.
6. core, `.agents/verify.sh`: the `rg` hex check from UX-PLAN.
