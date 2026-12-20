// Panel focus: the border of the panel that gains focus moves to its colour
// and the one that loses it goes back to faint, both over FOCUS_MS. Colour
// only and short, as befits a key pressed many times a day; it shows where
// 1, 2, 3 or Tab landed.
import { easeOut, type Frame } from "tui"
import type { Panel } from "../../core/types.ts"
import { type Clock, createShots } from "./clock.ts"

export const FOCUS_MS = 120

export interface FocusMotion {
  observe(frame: Frame, panel: Panel): void
  /** How focused a panel's border looks: 0 faint, 1 its colour. */
  level(frame: Frame, panel: Panel): number
}

export function createFocusMotion(clock: Clock): FocusMotion {
  const shots = createShots<Panel>(clock)
  let current: Panel | undefined
  return {
    observe(frame, panel) {
      if (current && panel !== current) {
        shots.start(current, frame.time)
        shots.start(panel, frame.time)
      }
      current = panel
    },
    level(frame, panel) {
      const p = shots.at(frame, panel, FOCUS_MS)
      const on = panel === current
      if (p === undefined) return on ? 1 : 0
      return on ? easeOut(p) : 1 - easeOut(p)
    },
  }
}
