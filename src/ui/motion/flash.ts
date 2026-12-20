// A short highlight on a row the selection jumped to: full at once, then
// fading over FLASH_MS. Asks for frames only while it fades.
import { easeIn, type Frame } from "tui"
import { type Clock, createClock, createShots } from "./clock.ts"

export const FLASH_MS = 1200

export interface Flash {
  /** Starts the highlight on a finding at the next frame. */
  trigger(findingId: string): void
  /** The finding and how bright, 0 to 1, this frame. */
  at(frame: Frame): { findingId: string; level: number }
}

export function createFlash(clock: Clock = createClock({ mode: "on", redraw: () => {} })): Flash {
  const shots = createShots<string>(clock)
  let findingId = ""
  return {
    trigger(id) {
      shots.clear()
      findingId = id
      shots.start(id)
    },
    at(frame) {
      const p = shots.at(frame, findingId, FLASH_MS)
      return { findingId, level: p === undefined ? 0 : 1 - easeIn(p) }
    },
  }
}
