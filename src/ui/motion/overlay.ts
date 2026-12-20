// An overlay (help, the action menu) comes in from OVERLAY_ROWS below its
// place, its colours rising from the background, over OVERLAY_MS (Hunk's
// pane reveal). The distance stays short: a terminal moves in whole rows.
// It closes at once.
import type { Frame } from "tui"
import type { Overlay } from "../state.ts"
import { type Clock, outQuad } from "./clock.ts"

export const OVERLAY_MS = 180
export const OVERLAY_ROWS = 2

export interface OverlayMotion {
  observe(frame: Frame, overlay: Overlay | undefined): void
  /** Rows below its place, and how much of its colour shows, 0 to 1. */
  at(frame: Frame): { offset: number; level: number }
}

export function createOverlayMotion(clock: Clock): OverlayMotion {
  let open = false
  let start = -Infinity
  return {
    observe(frame, overlay) {
      if (overlay && !open) start = frame.time
      open = overlay !== undefined
    },
    at(frame) {
      const eased = outQuad(clock.progress(frame, start, OVERLAY_MS))
      return { offset: Math.round(OVERLAY_ROWS * (1 - eased)), level: eased }
    },
  }
}
