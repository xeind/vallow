# Handoff: motion session (UX-PLAN workstream 2, wave 3 motion)

Owns `src/ui/motion/` and `docs/v2/ux/motion.md`. No git writes without approval.

## Finished
- Workstream 2 animations landed (e3f1fd6); ui wired createMotion and the draw/ levels.
- Wave 3 (docs/v2/briefs/wave3-comments.md), uncommitted, verify passes (269 tests);
  messages in /tmp/vallow-commit-motion.txt (3 commits):
  wave ripples left to right (wave.test.ts); pulse fires on each new agent note id,
  so replies pulse (pulse.test.ts); WAVE_TICK_MS and default clocks deleted.
- Step 0 of the brief has no motion rows.

## In progress
- Waiting for core to merge (`[motion → core] ready to merge` in REQUESTS.md).

## Next 3 steps
1. After the merge, and once ui draws the wave 3 thread and toast: run the app in Rex on
   fixture-health, add an agent reply with `vallow session note reply`, check the ◆N pulse.
2. Re-measure: `node src/ui/motion/measure_vallow.mjs first-frame <root> 15` (budget ≤ 381 ms)
   and `idle-cpu <root> 60` (< 1 %, 0 bytes); write the numbers in docs/v2/ux/motion.md.
3. Answer motion findings in review pass 2 / agy's reviews, if any.
