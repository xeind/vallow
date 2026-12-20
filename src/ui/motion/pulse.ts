// An agent's note or reply arrives: the row's ◆N badge pulses twice over
// PULSE_MS, so a note from another pane is seen. Notes there at start do not
// pulse. Arrivals are new note ids, so a note removed in the same update does
// not hide one added.
import type { Frame } from "tui"
import type { Session } from "../../core/types.ts"
import { type Clock, createShots } from "./clock.ts"

export const PULSE_MS = 600
const PULSES = 2

export interface PulseMotion {
  observe(frame: Frame, session: Session): void
  /** How bright a finding's note badge is above rest, 0 to 1. */
  level(frame: Frame, findingId: string): number
}

export function createPulseMotion(clock: Clock): PulseMotion {
  const shots = createShots<string>(clock)
  let lastNotes: Session["notes"] | undefined
  let seen: Set<string> | undefined
  return {
    observe(frame, session) {
      if (session.notes === lastNotes) return
      lastNotes = session.notes
      const now = new Set<string>()
      for (const n of session.notes) {
        if (n.author !== "agent") continue
        now.add(n.id)
        if (seen && !seen.has(n.id)) shots.start(n.findingId, frame.time)
      }
      seen = now
    },
    level(frame, findingId) {
      const p = shots.at(frame, findingId, PULSE_MS)
      return p === undefined || p >= 1 ? 0 : Math.sin(Math.PI * PULSES * p) ** 2
    },
  }
}
