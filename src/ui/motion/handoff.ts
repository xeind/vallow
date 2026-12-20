// The ✓ / ✗ settle after an agent's re-run (wave2-usecases §2). A fixed
// finding leaves a ✓ ghost row that holds, then fades and goes; a finding
// still there lands its ✗ badge bright and rests. Timed from the wall clock
// (the delegation's outcome.at), as draw/delegation.ts reads it.
import { easeIn, easeOut, type Frame } from "tui"
import type { Clock } from "./clock.ts"

export const HOLD_MS = 400
export const SETTLE_MS = 2400
export const LAND_MS = 300

export interface HandOffMotion {
  /**
   * fixed: how bright the ✓ ghost is, 1 to 0, and 0 once it is gone (SETTLE_MS). remaining: how
   * much brighter the ✗ badge is than at rest, 1 to 0 over LAND_MS. Motion off keeps the ghost
   * at full until it goes, as it says what the agent fixed.
   */
  level(frame: Frame, ageMs: number, outcome: "fixed" | "remaining"): number
}

export function createHandOffMotion(clock: Clock): HandOffMotion {
  return {
    level(frame, ageMs, outcome) {
      const age = Math.max(0, ageMs)
      const span = outcome === "fixed" ? SETTLE_MS : LAND_MS
      if (age >= span) return 0
      if (clock.mode === "off") {
        if (outcome === "remaining") return 0
        clock.wake(span - age)
        return 1
      }
      frame.animate()
      if (outcome === "remaining") return 1 - easeOut(age / LAND_MS)
      return age < HOLD_MS ? 1 : 1 - easeIn((age - HOLD_MS) / (SETTLE_MS - HOLD_MS))
    },
  }
}
