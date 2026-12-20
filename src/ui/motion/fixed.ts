// "N fixed" after a re-run: the number counts up to its new value and the
// label glows, then rests. Both ask for frames only while they move.
import { createTransition, easeOut, type Frame, type Transition } from "tui"

export interface FixedMotion {
  count: Transition
  glow: Transition
}

export function createFixedMotion(): FixedMotion {
  return { count: createTransition(0, { duration: 700, easing: easeOut }), glow: createTransition(0, { duration: 1400 }) }
}

/** The number to show this frame and how bright its glow is, 0 to 1. */
export function fixedAt(m: FixedMotion, frame: Frame, fixed: number): { shown: number; glow: number } {
  if (m.count.target !== fixed) {
    if (fixed > m.count.target) {
      m.glow.set(1)
      m.glow.to(0)
    }
    m.count.to(fixed)
  }
  return { shown: Math.round(m.count.update(frame)), glow: m.glow.update(frame) }
}
