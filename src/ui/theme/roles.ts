// Semantic colour roles. Views ask for a role ("dim", "area.dupes"), never a
// hex, so every theme fills the same table (Hunk's method). Design and
// contrast rules: docs/v2/ux/look.md.
import { type Frame, paint } from "tui"
import type { MarkTone, Panel } from "../../core/types.ts"
import { type Hex, mixHex, ratio } from "./contrast.ts"
import { nightingale } from "./nightingale.ts"
import { type SyntaxTheme, syntaxTheme } from "./syntax.ts"

export { nightingale }

export interface Palette {
  background: string // the ground; painted only when the theme's ground is "paint"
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
  /** The user's own comments: ✎N, "✎ you", the composer frame, "✎ 3 open". Agent notes keep `accent`. */
  noteUser: string
}

export interface Theme {
  name: string
  kind: "dark" | "light"
  /** "paint" fills every cell with `background`; "terminal" leaves the terminal's own. */
  ground: "paint" | "terminal"
  palette: Palette
  /** Clone colours, cycled by clone. Derived themes keep them visibly apart. */
  identity: readonly string[]
  syntax: SyntaxTheme
}

export const nightingaleTheme: Theme = {
  name: "nightingale",
  kind: "dark",
  ground: "terminal",
  palette: nightingale,
  identity: [nightingale.func, nightingale.keyword, nightingale.constant, nightingale.tag, nightingale.string],
  syntax: syntaxTheme,
}

let current: Theme = nightingaleTheme
let version = 0

/** The current theme's roles. setTheme changes this object in place, so `palette.x` read at draw time follows a switch. */
export const palette: Palette = { ...nightingale }

export type Role = Exclude<keyof Palette, "areaDead" | "areaDupes" | "areaHealth">

const identityList: string[] = [...nightingaleTheme.identity]
/** Each clone's tree reads as one unit in one of these, cycled by clone. setTheme refills it in place. */
export const identity: readonly string[] = identityList

export function setTheme(t: Theme): void {
  if (t === current) return
  current = t
  Object.assign(palette, t.palette)
  identityList.splice(0, identityList.length, ...t.identity)
  version++
}

export function currentTheme(): Theme {
  return current
}

/** The code preview's TextMate theme for the current theme. Its name is unique per theme. */
export function currentSyntax(): SyntaxTheme {
  return current.syntax
}

/** Changes on every setTheme: a cache of coloured output keys on it. */
export function themeVersion(): number {
  return version
}

/** Paints the whole frame with the ground, when the theme paints one. Call it first. */
export function paintGround(frame: Frame): void {
  if (current.ground === "paint") paint(frame, frame.rect, { bg: palette.background as Hex })
}

export function areaColor(p: Panel): string {
  return p === "dead-code" ? palette.areaDead : p === "dupes" ? palette.areaDupes : palette.areaHealth
}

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
  // on a painted ground, text without a background must not show the terminal's through it
  const bg = hex(i.bg) ?? (current.ground === "paint" ? (palette.background as Hex) : undefined)
  return frame.styles.style({
    ...(fg ? { fg } : {}),
    ...(bg ? { bg } : {}),
    ...(i.bold ? { bold: true } : {}),
    ...(i.italic ? { italic: true } : {}),
    ...(i.underline ? { underline: true } : {}),
    ...(i.strikethrough ? { strikethrough: true } : {}),
  })
}

/** Text for a label drawn on `c` (a badge, a mark): the ground or the text colour, whichever reads better. */
export function onColor(c: string): Hex {
  const bg = palette.background as Hex
  const fg = palette.text as Hex
  return ratio(bg, c as Hex) >= ratio(fg, c as Hex) ? bg : fg
}

/** A badge or sign on `ground`: plain while it keeps 3:1, else a filled chip (look.md, "Comment parts"). */
export function signOn(c: string, ground: string): { fg: Hex; bg?: Hex } {
  return ratio(c as Hex, ground as Hex) >= 3 ? { fg: c as Hex } : { fg: onColor(c), bg: c as Hex }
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
  return mixHex(a as Hex, b as Hex, t)
}
