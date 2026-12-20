// Confetti when a re-run takes a panel from some findings to none: a rare
// win, so it gets more room than anything else. Pieces start near the top of
// the panel's list, are tossed sideways, fall, and fade over the last
// FADE_MS. A seeded random source, so the same burst draws the same frames.
import type { Frame, Rect } from "tui"
import { type Panel, panelOf, type Session } from "../../core/types.ts"
import type { Clock } from "./clock.ts"

export const CONFETTI_MS = 2500
export const FADE_MS = 800
export const PIECES = 24
const GLYPHS = ["·", "•", "✦", "▪", "◆"]

export interface Particle {
  x: number
  y: number
  glyph: string
  /** How bright, 0 to 1. */
  level: number
}

export interface ConfettiMotion {
  observe(frame: Frame, session: Session): void
  /** The pieces over `area` (the panel's list) this frame, clipped to it. */
  at(frame: Frame, panel: Panel, area: Rect): Particle[]
}

// mulberry32
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function createConfettiMotion(clock: Clock, seed = 1): ConfettiMotion {
  let counts: Map<Panel, number> | undefined
  const bursts = new Map<Panel, { start: number; seed: number }>()
  let fired = 0
  return {
    observe(frame, session) {
      if (!session.result) return
      const now = new Map<Panel, number>([["dead-code", 0], ["dupes", 0], ["health", 0]])
      for (const f of session.result.findings) now.set(panelOf(f), (now.get(panelOf(f)) ?? 0) + 1)
      if (counts)
        for (const [panel, n] of now) if (n === 0 && (counts.get(panel) ?? 0) > 0) bursts.set(panel, { start: frame.time, seed: seed + fired++ })
      counts = now
    },
    at(frame, panel, area) {
      const burst = bursts.get(panel)
      if (!burst) return []
      const p = clock.progress(frame, burst.start, CONFETTI_MS)
      if (p >= 1) {
        bursts.delete(panel)
        return []
      }
      const t = (p * CONFETTI_MS) / 1000
      const level = Math.min(1, ((1 - p) * CONFETTI_MS) / FADE_MS)
      const rand = random(burst.seed)
      // a cell is about twice as tall as wide: speeds across are twice those down
      const gravity = Math.max(4, area.rows) * 0.6
      const out: Particle[] = []
      for (let i = 0; i < PIECES; i++) {
        const x0 = area.x + rand() * area.columns
        const y0 = area.y + rand() * 2
        const vx = (rand() - 0.5) * 8
        const vy = -rand() * Math.max(2, area.rows) * 0.4
        const glyph = GLYPHS[Math.floor(rand() * GLYPHS.length)] ?? "·"
        const x = Math.round(x0 + vx * t)
        const y = Math.round(y0 + vy * t + (gravity * t * t) / 2)
        if (x >= area.x && x < area.x + area.columns && y >= area.y && y < area.y + area.rows) out.push({ x, y, glyph, level })
      }
      return out
    },
  }
}
