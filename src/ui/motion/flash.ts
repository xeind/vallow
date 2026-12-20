// A short highlight on a row the selection jumped to: full at once, then
// fading over FLASH_MS. Asks for frames only while it fades.
import { createTransition, easeIn, type Frame } from "tui"

const FLASH_MS = 1200

export interface Flash {
  /** Starts the highlight on a finding at the next frame. */
  trigger(findingId: string): void
  /** The finding and how bright, 0 to 1, this frame. */
  at(frame: Frame): { findingId: string; level: number }
}

export function createFlash(): Flash {
  const level = createTransition(0, { duration: FLASH_MS, easing: easeIn })
  let findingId = ""
  let pending = false
  return {
    trigger(id) {
      findingId = id
      pending = true
    },
    at(frame) {
      if (pending) {
        pending = false
        level.set(1)
        level.to(0)
      }
      return { findingId, level: level.update(frame) }
    },
  }
}
