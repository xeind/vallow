// "N fixed" after a re-run: the number counts up to its new value and the
// label glows, then rests. Both ask for frames only while they move.
import { easeOut, type Frame } from "tui"
import { type Clock, createClock } from "./clock.ts"

export const COUNT_MS = 400
export const GLOW_MS = 1400

export interface FixedMotion {
  clock: Clock
  from: number
  to: number
  start: number
  glowStart: number
}

export function createFixedMotion(clock: Clock = createClock({ mode: "on", redraw: () => {} })): FixedMotion {
  return { clock, from: 0, to: 0, start: -Infinity, glowStart: -Infinity }
}

/** The number to show this frame and how bright its glow is, 0 to 1. */
export function fixedAt(m: FixedMotion, frame: Frame, fixed: number): { shown: number; glow: number } {
  const count = () => m.from + (m.to - m.from) * easeOut(m.clock.progress(frame, m.start, COUNT_MS))
  if (fixed !== m.to) {
    // a new target starts from where the count is now; only a rise glows
    if (fixed > m.to) m.glowStart = frame.time
    m.from = count()
    m.to = fixed
    m.start = frame.time
  }
  return { shown: Math.round(count()), glow: 1 - m.clock.progress(frame, m.glowStart, GLOW_MS) }
}
