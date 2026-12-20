// A braille wave for "fallow is running", ported from rex-pack
// ui/src/waves.ts (COMET_WAKE), which came from pi-tatui. One crest crosses
// every 1.6 s and leaves a fading wake. Two dot columns make one braille
// cell; each cell holds a pose for HOLD seconds, so a strip changes at about
// 4 frames a second per cell, not 60.

const PERIOD = 1.6
const HOLD = 0.25
const mod = (a: number, b: number): number => ((a % b) + b) % b
/** A dot column lighting rows counted from the bottom, as a mask of rows from the top. */
const up = (...rows: number[]): number => rows.reduce((m, r) => (r >= 0 && r <= 3 ? m | (1 << (3 - r)) : m), 0)

function comet(t: number, n: number): number[] {
  const head = (mod(t, PERIOD) / PERIOD) * (n + 8) - 2
  return Array.from({ length: n }, (_, column) => {
    const behind = head - column
    if (behind < -1.5 || behind > 9) return up(0)
    const strength = Math.exp(-Math.max(0, behind) / 3.2) * (behind >= 0 ? 1 : Math.max(0, 1 + behind / 1.5))
    const top = Math.min(3, Math.max(0, Math.round(strength * 3)))
    return top >= 2 ? up(top, top - 1) : up(top)
  })
}

const LEFT = [0x01, 0x02, 0x04, 0x40]
const RIGHT = [0x08, 0x10, 0x20, 0x80]

export interface WaveCell {
  glyph: string
  /** How lit the cell is, 0 to 1: its colour. */
  level: number
}

/** The wave's cells at t seconds. */
export function waveCells(t: number, cells: number): WaveCell[] {
  const n = 2 * cells
  const cols: number[] = []
  for (let i = 0; i < cells; i++) {
    const lag = (HOLD * i) / cells
    cols.push(...comet(Math.floor((t + lag) / HOLD) * HOLD - lag, n).slice(2 * i, 2 * i + 2))
  }
  const out: WaveCell[] = []
  for (let i = 0; i < cells; i++) {
    const a = cols[2 * i] ?? 0
    const b = cols[2 * i + 1] ?? 0
    let bits = 0
    for (let row = 0; row < 4; row++) {
      if ((a >> row) & 1) bits |= LEFT[row] ?? 0
      if ((b >> row) & 1) bits |= RIGHT[row] ?? 0
    }
    const lit = a | b
    // the lowest set bit is the top lit row
    out.push({ glyph: String.fromCharCode(0x2800 + bits), level: lit ? (3 - Math.log2(lit & -lit)) / 3 : 0 })
  }
  return out
}

/** How often the wave needs a frame while it runs, in ms: a cell changes every HOLD / cells. */
export const WAVE_TICK_MS = 80
