// An agent's note arrives: the row's ◆N badge pulses twice over PULSE_MS, so
// a note from another pane is seen. Notes there at start do not pulse.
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
  let counts: Map<string, number> | undefined
  return {
    observe(frame, session) {
      if (session.notes === lastNotes) return
      lastNotes = session.notes
      const now = new Map<string, number>()
      for (const n of session.notes) if (n.author === "agent") now.set(n.findingId, (now.get(n.findingId) ?? 0) + 1)
      if (counts) for (const [id, n] of now) if (n > (counts.get(id) ?? 0)) shots.start(id, frame.time)
      counts = now
    },
    level(frame, findingId) {
      const p = shots.at(frame, findingId, PULSE_MS)
      return p === undefined || p >= 1 ? 0 : Math.sin(Math.PI * PULSES * p) ** 2
    },
  }
}
