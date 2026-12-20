// Semantic colour roles. Views ask for a role ("dim", "area.dupes"), never a
// hex, so a second theme only has to fill the same table (Hunk's method).
// The palette is nightingale.nvim's, as Go v1 used it (internal/ui/theme.go).
import type { Frame } from "tui"
import type { MarkTone, Panel } from "../../core/types.ts"

export interface Palette {
  accent: string // focus, headers, the hit line
  selection: string // selected row in the focused panel
  onSelection: string
  text: string
  dim: string
  faint: string // borders at rest, gutters
  surface: string // raised rows, stats table, keycaps
  good: string
  warn: string
  bad: string
  // syntax scale for the code preview
  keyword: string
  string: string
  func: string
  tag: string
  constant: string
  comment: string
  // area identity: Dead Code, Dupes, Health
  areaDead: string
  areaDupes: string
  areaHealth: string
}

export const nightingale: Palette = {
  accent: "#85a8da",
  selection: "#283c57",
  onSelection: "#DCD7BA",
  text: "#DCD7BA",
  dim: "#909398",
  faint: "#363636",
  surface: "#2a2a2a",
  good: "#89c471",
  warn: "#FF9E3B",
  bad: "#e14c4c",
  keyword: "#a584c0",
  string: "#98BB6C",
  func: "#85a8da",
  tag: "#769acc",
  constant: "#f5a284",
  comment: "#727169",
  areaDead: "#f5a284",
  areaDupes: "#a584c0",
  areaHealth: "#89c471",
}

export const palette: Palette = nightingale

export type Role = Exclude<keyof Palette, "areaDead" | "areaDupes" | "areaHealth">

export function areaColor(p: Panel): string {
  return p === "dead-code" ? palette.areaDead : p === "dupes" ? palette.areaDupes : palette.areaHealth
}

/** Each clone's tree reads as one unit in one of these, cycled by clone. */
export const identity: readonly string[] = [palette.func, palette.keyword, palette.constant, palette.tag, palette.string]

export interface Ink {
  fg?: Role | `#${string}`
  bg?: Role | `#${string}`
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
}

const hex = (c: Ink["fg"]): `#${string}` | undefined =>
  c === undefined ? undefined : c.startsWith("#") ? (c as `#${string}`) : (palette[c as Role] as `#${string}`)

/** A style id for a role pair. tui keeps each style once, so this is cheap every frame. */
export function ink(frame: Frame, i: Ink): number {
  const fg = hex(i.fg)
  const bg = hex(i.bg)
  return frame.styles.style({
    ...(fg ? { fg } : {}),
    ...(bg ? { bg } : {}),
    ...(i.bold ? { bold: true } : {}),
    ...(i.italic ? { italic: true } : {}),
    ...(i.underline ? { underline: true } : {}),
    ...(i.strikethrough ? { strikethrough: true } : {}),
  })
}

/** 2 = bad, 1 = warn, 0 = no signal. Same buckets as Go v1's severityRank. */
export type Severity = 0 | 1 | 2

export function severityColor(s: Severity): Role {
  return s === 2 ? "bad" : s === 1 ? "warn" : "dim"
}

/** The colour of an agent's mark, by its tone. */
export function markColor(tone: MarkTone): `#${string}` {
  const role: Role = tone === "info" ? "accent" : tone === "warning" ? "warn" : tone === "error" ? "bad" : "dim"
  return palette[role] as `#${string}`
}

/** Linear blend of two #rrggbb colours, t from 0 (a) to 1 (b). */
export function mix(a: string, b: string, t: number): `#${string}` {
  const pa = Number.parseInt(a.slice(1), 16)
  const pb = Number.parseInt(b.slice(1), 16)
  const ch = (shift: number) => {
    const x = (pa >> shift) & 255
    const y = (pb >> shift) & 255
    return Math.round(x + (y - x) * Math.min(1, Math.max(0, t)))
  }
  const v = (ch(16) << 16) | (ch(8) << 8) | ch(0)
  return `#${v.toString(16).padStart(6, "0")}`
}
