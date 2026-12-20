# Motion design (UX-PLAN workstream 2)

Owner: motion. Written 2026-12-20 before the round commit; updated the
same day after the build. Every animation below exists in `src/ui/motion/`
with its test; none draws until ui wires it (REQUESTS.md, `[motion → ui]`).
Scope: `src/ui/motion/`. ui draws; motion says what each frame looks like
and when the next frame is due.

## Today's build

### What moves now

| Animation | Code | Timing | How it gets frames |
| --- | --- | --- | --- |
| Braille wave + elapsed time in the header while fallow runs | `wave.ts` → `chrome.ts` | 1.6 s crest, each cell holds 250 ms | `app.ts` sets an 80 ms `setTimeout` while `run.state === "running"` |
| Wave beside "pi" on a delegated row | `wave.ts` → `list.ts` | same | same timer, while a delegation has no outcome |
| "N fixed" counts up and glows | `fixed.ts` → `chrome.ts` | count 700 ms `easeOut`, glow 1400 ms `linear` | `createTransition` calls `frame.animate()` (60 fps) |
| Row flash after an agent moves focus | `flash.ts` → `list.ts` | 1200 ms `easeIn`, 1 → 0 | `createTransition` |
| ✓ ghost of a finding pi fixed | `draw/delegation.ts`, `list.ts` | 2400 ms linear fade, wall clock | `list.ts` calls `frame.animate()` while a ghost lives |

### Gaps against the roadmap rules

1. **No off switch.** Nothing reads `VALLOW_MOTION` or a `motion` config key.
2. **Resize is not handled.** A transition that runs during a resize keeps
   running; nothing jumps to the end state.
3. **Frames come from two places.** `app.ts` decides from session state when
   the wave needs frames; `list.ts` decides for ghosts. A new animation
   would add a third place. The plan says one clock.
4. **"N fixed" timing** is 700 ms, the roadmap says 400 ms.
5. **Ghost timing lives in draw/** (`SETTLE_MS`), so ui and motion both own
   settle timing.

### Measured baseline

Method: `src/ui/motion/measure_vallow.mjs` runs
`node src/main.ts src/ui/draw/testdata/health` inside macOS `script` with
`stty cols 200 rows 60`, so the pane is exactly 200×60 and nothing else
draws into it.

| Metric | Result | Notes |
| --- | --- | --- |
| First frame (spawn → first header bytes), 15 runs | median **361 ms**, min 310, max 462 | Node start alone is 20 ms; `import("./src/ui/app.ts")` alone is 150 ms. The other ~190 ms is main.ts's own imports, the session server, the config and the first draw (inferred; not split further). |
| Idle CPU after the run ends, 60 s, as `measure_cpu.sh` does (CPU time before and after) | **0.00 %** of one core (0.31 s → 0.31 s) | `ps` counts in 0.01 s steps, so the bound is < 0.017 %. The app wrote **0 bytes** to the terminal in the window: no frames while idle. |

Budget after the work: first frame ≤ 381 ms median (+20 ms), idle < 1 %
and still 0 bytes over 60 s.

## Rules every animation follows

- **Frames only while something moves.** Transitions get frames through
  tui's `frame.animate()` (60 fps, stops when they rest). Loops (the
  waves) get one timer, owned by motion, at their own pace (80 ms). No
  `fps` on the app.
- **Off.** `VALLOW_MOTION=off`, or `"motion": "off"` in the config, gives
  every one-shot its end state on the first frame. Loops draw at time 0
  (a still glyph), and the timer ticks once a second only while an elapsed
  time is on screen, so `3s` still counts.
- **Resize.** When `frame.rect` differs from the last frame, every one-shot
  jumps to its end state and confetti stops. Loops keep stepping: they show
  live state, and they redraw ~12 times a second at most.
- **Input wins.** No animation delays a key. A key that changes the target
  restarts the transition from where it is (tui's `createTransition` does
  this).
- **Keyboard actions move little.** Per ui-craft, keyboard-triggered motion
  is colour only, ≤ 150 ms (panel focus, help). Rare events (zero
  findings, an agent's fix) get more.
- **Few things at once.** When more than 12 rows of one panel change in a
  run, rows do not settle one by one; only the counts move.

## The animations

Easing names: `easeOut`, `easeIn`, `easeInOut`, `linear` are tui's;
`outQuad` is `1 − (1 − t)²`, defined in motion (Hunk's overlay curve).
"Level" is a number from 0 to 1 that ui maps to colour; motion never
picks colours.

### 1. Run wave (exists, Wave 1)
- **Trigger:** `run.state === "running"`; and a delegation without an outcome.
- **Frames:** `waveCells(t, n)` unchanged. Next frame in 80 ms.
- **Off:** `waveCells(0, n)`; header timer ticks once a second.
- **Change:** the 80 ms timer moves from `app.ts` into `motion.loop()`.
- **Direction (wave 3):** each cell takes its next pose `i / cells` of a
  hold after the cell to its left, so every step ripples left to right,
  the way the crest moves. Before, the right-hand cells changed first and
  a slow refresh showed only a right-to-left ripple (`wave.test.ts`).

### 2. "N fixed" count-up (exists, Wave 1)
- **Trigger:** `fixedIds(s).length` rises.
- **Duration:** count 400 ms `easeOut` (was 700); glow 1400 ms `linear`.
- **Off:** shows the number, glow 0.
- **Change:** duration only.

### 3. Row settle out: a fixed finding
- **Trigger:** a new `RunResult` object lacks a finding id the previous one
  had. Not on the first result. Not for ids in any delegation (animation
  9 draws those). Not in a panel where more than 12 rows changed.
- **Duration:** 300 ms, `easeOut`. The title is struck through all along
  and its colour moves to faint as `level` falls. At 300 ms the row goes
  and the rows below close up by one line. A terminal row cannot shrink,
  so the close-up is one step.
- **Frames:** a ghost row at the finding's old index, with `level` 1 → 0.
- **Off:** the row is gone on the first frame.

### 4. Row settle in: a new finding
- **Trigger:** a new result has an id the previous one lacked. Not on the
  first result.
- **Duration:** 600 ms, `easeOut`. The row appears at once on an accent
  tint; the tint fades to the normal background.
- **Frames:** `level` 1 → 0 for that id; ui mixes the background toward
  the accent by `0.35 × level`.
- **Off:** no tint.

### 5. Health gauge
- **Trigger:** `result.healthScore.score` changes between two results.
  The first result shows its score at once.
- **Duration:** 500 ms `easeInOut` (a value moving while on screen).
- **Frames:** `shown` (rounded score) and `direction` (−1, 0, 1) while it
  moves, so ui can colour the change good or bad; 0 at rest.
- **Off:** the new score at once.

### 6. Panel focus border
- **Trigger:** `view.panel` changes.
- **Duration:** 120 ms `easeOut`, both the panel that gains focus (faint →
  area colour) and the one that loses it (back to faint).
- **Frames:** `level` per panel, 0 at rest, 1 focused.
- **Off:** 0 or 1 at once.
- **Why it stays despite being keyboard-driven:** colour only and under
  150 ms, and `1`/`2`/`3` jump across the screen, so the eye needs a cue
  where focus landed.

### 7. Overlay enter (help, action menu)
- **Trigger:** `view.overlay` goes from unset to set.
- **Duration:** 180 ms `outQuad`. The box starts 2 rows low and its
  colours mixed 40 % toward the background, and reaches its place and
  full colour together. A full-height slide in whole rows would jump in
  big steps, so the distance stays at 2 rows.
- **Exit:** none. Esc closes it at once.
- **Frames:** `{ offset: rows, level }`.
- **Off:** offset 0, level 1.

### 8. Confetti at zero
- **Trigger:** a panel's finding count goes from > 0 to 0 between two
  results. Not when a filter empties the list. Once per such change.
- **Duration:** 2.5 s. About 24 glyphs (`· • ✦ ▪ ◆`) start along the top
  of the panel's list area with a random sideways speed, fall under
  gravity, and fade over the last 800 ms. A seeded random source, so tests
  read fixed frames.
- **Frames:** `Particle[]` (`x`, `y`, glyph, `level`), clipped to the panel.
  ui draws them over the empty state, under overlays.
- **Off:** none; the calm "clean" state shows.

### 9. Agent hand-off settle (✓ / ✗)
- **Trigger:** a delegation gains an `outcome`.
- **✓ (fixed):** the ghost row shows `✓ pi 2m14s` at full `good`, holds
  400 ms, then fades to faint over 2000 ms `easeIn` and goes (2.4 s in
  all, as now).
- **✗ (remaining):** the `✗ pi` badge lands with `level` 1 → 0 over
  300 ms `easeOut` (ui brightens it by level), then rests.
- **Off:** the ✓ ghost shows still at full colour for 2.4 s, then goes.
  It carries information (what the agent fixed), so off keeps it and drops
  only the fade; one timer (`clock.wake`) redraws to remove it. ✗ rests at
  once.
- **Resize:** the one exception to the resize rule. Its end state removes
  what the agent fixed from the screen, and it is timed from the wall
  clock (`outcome.at`), so it keeps its course.
- **Change:** `SETTLE_MS` and the life curve move from `draw/delegation.ts`
  into motion; ui keeps `ghostsOf` for the data and asks motion for `life`.

### 10. Agent note pulse
- **Trigger:** an agent note or reply with a new id appears on a finding.
  Ids, not counts, so a reply that lands as another agent note goes
  still pulses. Resolving or reopening a thread, and the user's own
  notes, do not pulse.
- **Duration:** 600 ms, two pulses: `level = sin²(π t / 300 ms)`.
- **Frames:** `level` for that finding's `◆N` badge; ui brightens the
  badge background by it.
- **Off:** 0.

### 11. Focus flash (exists)
- **Trigger:** `followFocus` moved the selection for an agent.
- **Duration:** 1200 ms `easeIn`, 1 → 0. No change.
- **Off:** 0.

## API ui calls

One object, made once in `app.ts` (`src/ui/motion/motion.ts`):

```ts
motionMode(process.env, config.motion)               // "on" | "off"
const motion = createMotion({ mode, redraw })
motion.begin(frame, session, view)                    // first in view()
waveCells(motion.loop(frame), n)                      // a wave; 80 ms redraws
fixedAt(motion.fixed, frame, n)                       // { shown, glow }
motion.flash.trigger(id); motion.flash.at(frame)      // { findingId, level }
motion.rows.leaving(frame, panel)                     // { finding, index, level }[]
motion.rows.arriving(frame, id)                       // tint level
motion.gauge.at(frame)                                // { shown, direction } | undefined
motion.focus.level(frame, panel)                      // border level
motion.overlay.at(frame)                              // { offset, level }
motion.confetti.at(frame, panel, listRect)            // { x, y, glyph, level }[]
motion.pulse.level(frame, id)                         // ◆N badge level
motion.handOff.level(frame, ageMs, "fixed" | "remaining")
motion.dispose()                                      // on detach
```

`motion.fixed` and `motion.flash` keep the types draw/ reads today, so the
first wiring step changes app.ts only. One module per animation, all on
`clock.ts`: one resize check, one timer for loops and wakes, and
`progress(frame, start, ms)`, which returns 1 when motion is off or the
screen resized since `start`.

## Tests

Each animation gets one `node:test` file in `src/ui/motion/` that drives
`createTestApp` with a stub view (rex-pack's `motion.test.ts` method:
`mock.timers` plus `app.advance(ms)`) and checks:

1. the first frame after the trigger (level 1, or the start value);
2. a middle frame differs from both ends;
3. the end state at the stated duration;
4. with `mode: "off"`, the end state on the first frame;
5. after it ends, zero view calls over the next 2 s;
6. a `resize` mid-way gives the end state on the next frame.

Plus `motion.test.ts`: a still session draws one frame and no redraw in
2 s with every animation read, and `begin` starts each one from a re-run
and a view change. Idle CPU and first frame are measured again once ui
has wired motion; until then the running app does not load the new
modules, so a measurement now would repeat the baseline.

## Needed from other sessions

- **ux:** a `motion` key in the config. Done (`Config.motion`).
- **ui:** wire `createMotion` in app.ts, then read the levels in draw/.
  Done; `WAVE_TICK_MS` and the default clocks in `fixed.ts` and
  `flash.ts` are deleted.

## Open choices

- Panel focus (6) and overlay (7) are keyboard-driven. The design keeps
  them colour-led and short. If review pass 2 calls either laggy, drop it;
  the rest do not depend on them.
