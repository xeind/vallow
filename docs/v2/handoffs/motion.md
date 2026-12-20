# Handoff: motion session (UX-PLAN workstream 2)

Owns `src/ui/motion/` and `docs/v2/ux/motion.md`. No git writes without approval.

## Finished (uncommitted; message in /tmp/vallow-commit-motion.txt)
- Design note `docs/v2/ux/motion.md`: 11 animations, rules, API, baseline.
- `clock.ts` (mode, resize, progress, one loop/wake timer), `harness.ts` (test drive + fixtures),
  `fixed.ts` (400 ms), `flash.ts`, `rows.ts`, `gauge.ts`, `focus.ts`, `overlay.ts`, `confetti.ts`,
  `handoff.ts`, `pulse.ts`, `motion.ts` (createMotion hub). 50 tests pass; verify passed.
- `measure_vallow.mjs`: first frame and idle CPU in a 200×60 pty. Baseline: 361 ms median, 0.00 % idle.
- ux added `Config.motion`; `motionMode(process.env, config.motion)` reads it.

## In progress
- Nothing draws yet: waiting on ui to wire createMotion (app.ts) and read the levels (draw/).

## Next 3 steps
1. When ui lands the wiring: run the app in Rex with VALLOW_MOTION=off and on; check each
   animation on fixture-health (`node src/main.ts src/ui/draw/testdata/health`).
2. Re-measure: `node src/ui/motion/measure_vallow.mjs first-frame <root> 15` (budget ≤ 381 ms)
   and `idle-cpu <root> 60` (< 1 %, 0 bytes); write the numbers in docs/v2/ux/motion.md.
3. Delete `WAVE_TICK_MS` (wave.ts) and the default `createClock` args in fixed.ts / flash.ts
   once ui no longer uses them.

## Open requests (docs/v2/REQUESTS.md)
- [motion → ui] app.ts wiring: createMotion, begin() first in view(), drop the WAVE_TICK_MS timer.
- [motion → ui] draw/ call sites (4)–(11): loop, focus border, overlay, gauge, rows, confetti,
  pulse, hand-off levels.
- [motion → ui] NOTE on the agent-200x60 snapshot and model.ts comments (verify passes now).
- Design exception: the ✓ hand-off ghost ignores resize (removing it would hide what was fixed).
