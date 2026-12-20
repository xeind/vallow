// The health score moves to its new value after a re-run, so the change is
// seen, not only the number. The first score shows at once.
import { easeInOut, type Frame } from "tui"
import type { Session } from "../../core/types.ts"
import type { Clock } from "./clock.ts"

export const GAUGE_MS = 500

export interface GaugeMotion {
  observe(frame: Frame, session: Session): void
  /** The score to show, and which way it moves (0 at rest); undefined without a score. */
  at(frame: Frame): { shown: number; direction: -1 | 0 | 1 } | undefined
}

export function createGaugeMotion(clock: Clock): GaugeMotion {
  let move: { from: number; to: number; start: number } | undefined
  const value = (frame: Frame) => {
    if (!move) return { value: 0, p: 1 }
    const p = clock.progress(frame, move.start, GAUGE_MS)
    return { value: move.from + (move.to - move.from) * easeInOut(p), p }
  }
  return {
    observe(frame, session) {
      const score = session.result?.healthScore?.score
      if (score === undefined || score === move?.to) return
      move = move ? { from: value(frame).value, to: score, start: frame.time } : { from: score, to: score, start: -Infinity }
    },
    at(frame) {
      if (!move) return undefined
      const { value: v, p } = value(frame)
      const direction = p >= 1 ? 0 : move.to > move.from ? 1 : -1
      return { shown: Math.round(v), direction }
    },
  }
}
