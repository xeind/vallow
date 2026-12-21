// A centred box that lists choices with one highlighted: the : palette and
// the T theme picker. The list scrolls to keep the highlight in view.
import { center, type Frame, type Rect, text, widthOf, wrap } from "tui"
import { ink, palette } from "../theme/roles.ts"
import { type Entrance, entering, overlayBorder } from "./chrome.ts"
import { fit } from "./list.ts"
import { drawPanel, drawScrollbar } from "./panel.ts"

export interface ChooserRow {
  label: string
  /** Shown right-aligned and dim: a key, a theme's kind. */
  note?: string
  /** A dot before the label: the theme the picker opened with. */
  marked?: boolean
}

export interface Chooser {
  title: string
  /** The typed text, for a chooser that filters; undefined draws no query line. */
  query?: string
  rows: readonly ChooserRow[]
  index: number
  /** What an empty list says. */
  empty: string
  /** Keep the largest box whatever the rows: a list that filters as you type must not jump (review-4 P18). */
  fixed?: boolean
}

const MAX_WIDTH = 64
const MAX_ROWS = 14

/** Where the chooser goes on `screen`; undefined when the screen has no room for a box. */
export function chooserRect(screen: Rect, c: Chooser): Rect | undefined {
  const head = c.query !== undefined ? 2 : 0
  const want = c.rows.reduce((m, r) => Math.max(m, widthOf(r.label) + (r.note ? widthOf(r.note) + 3 : 0)), widthOf(c.title) + 4) + 6
  const columns = Math.min(screen.columns - 2, c.fixed ? MAX_WIDTH : Math.max(36, Math.min(MAX_WIDTH, want)))
  const rows = Math.min(screen.rows - 2, head + (c.fixed ? MAX_ROWS : Math.max(1, Math.min(MAX_ROWS, c.rows.length))) + 2)
  if (columns < 12 || rows < 3 + head) return undefined
  return center(screen, columns, rows)
}

/**
 * The action menu: a small box under the selected row (over it when there
 * is no room below), its keys on the left. `row` is the selected row's rect.
 */
export function drawMenu(frame: Frame, row: Rect, entries: readonly { keys: string[]; label: string }[], enter?: Entrance): void {
  if (entries.length === 0) return
  const keys = entries.map((e) => e.keys.join(" "))
  const keyW = keys.reduce((m, k) => Math.max(m, widthOf(k)), 0) + 2
  const columns = Math.min(frame.rect.columns, Math.max(13, keyW + entries.reduce((m, e) => Math.max(m, widthOf(e.label)), 0) + 4))
  const rows = Math.min(frame.rect.rows, entries.length + 2)
  const x = Math.max(0, Math.min(row.x + 4, frame.rect.columns - columns))
  const below = row.y + 1 + rows <= frame.rect.rows - 1
  const y = below ? row.y + 1 : Math.max(0, row.y - rows)
  const r = entering(frame.rect, { x, y, columns, rows }, enter)
  for (let ry = r.y; ry < r.y + r.rows; ry++) text(frame, r.x, ry, " ".repeat(r.columns), ink(frame, {}), r)
  const inner = drawPanel(frame, r, { border: overlayBorder(enter), title: [{ text: "Actions", style: ink(frame, { fg: "accent", bold: true }) }] })
  entries.forEach((e, i) => {
    if (i >= inner.rows) return
    const ey = inner.y + i
    text(frame, inner.x + 1, ey, keys[i] ?? "", ink(frame, { fg: "accent", bold: true }), inner)
    text(frame, inner.x + 1 + keyW, ey, e.label, ink(frame, { fg: "text" }), inner)
  })
}

export function drawChooser(frame: Frame, c: Chooser, enter?: Entrance): void {
  const at = chooserRect(frame.rect, c)
  if (!at) return
  const r = entering(frame.rect, at, enter)
  for (let y = r.y; y < r.y + r.rows; y++) text(frame, r.x, y, " ".repeat(r.columns), ink(frame, {}), r)
  const inner = drawPanel(frame, r, {
    border: overlayBorder(enter),
    title: [{ text: c.title, style: ink(frame, { fg: "accent", bold: true }) }],
    footer: c.rows.length > 0 ? [{ text: `${Math.min(c.index, c.rows.length - 1) + 1} of ${c.rows.length}`, style: ink(frame, { fg: "dim" }) }] : [],
  })
  let y = inner.y
  if (c.query !== undefined) {
    const x = text(frame, inner.x + 1, y, "› ", ink(frame, { fg: "accent", bold: true }), inner)
    const qx = text(frame, x, y, fit(c.query, inner.columns - 4), ink(frame, { fg: "text" }), inner)
    text(frame, qx, y, "▏", ink(frame, { fg: "accent" }), inner)
    text(frame, inner.x, y + 1, "─".repeat(inner.columns), ink(frame, { fg: "faint" }), inner)
    y += 2
  }
  const box: Rect = { x: inner.x, y, columns: inner.columns, rows: inner.y + inner.rows - y }
  if (c.rows.length === 0) {
    text(frame, box.x + 2, box.y, fit(c.empty, box.columns - 3), ink(frame, { fg: "dim" }), box)
    return
  }
  const index = Math.max(0, Math.min(c.index, c.rows.length - 1))
  const top = Math.max(0, Math.min(index - Math.floor(box.rows / 2), c.rows.length - box.rows))
  c.rows.slice(top, top + box.rows).forEach((row, i) => {
    const ry = box.y + i
    const on = top + i === index
    const bg = on ? { bg: "selection" as const } : {}
    const line = { ...box, y: ry, rows: 1 }
    if (on) text(frame, box.x, ry, " ".repeat(box.columns), ink(frame, bg), line)
    const noteW = row.note ? widthOf(row.note) : 0
    let x = text(frame, box.x + 1, ry, row.marked ? "• " : "  ", ink(frame, { fg: "accent", ...bg }), line)
    x = text(frame, x, ry, fit(row.label, box.columns - 4 - (noteW ? noteW + 2 : 0)), ink(frame, { fg: on ? "onSelection" : "text", bold: on, ...bg }), line)
    if (row.note) text(frame, box.x + box.columns - 1 - noteW, ry, row.note, ink(frame, { fg: on ? "onSelection" : "dim", ...bg }), line)
  })
  drawScrollbar(frame, r.x + r.columns - 1, box.y, box.rows, c.rows.length, top + 1, box.rows, palette.accent as `#${string}`)
}

export interface ComposerBox {
  title: string
  text: string
}

/**
 * The comment composer: a box over the bottom of the Detail pane `area`,
 * as tall as the text needs (at least 3 lines), the cursor after the last
 * character. Long text shows its end, where the user types.
 */
export function drawComposer(frame: Frame, area: Rect, c: ComposerBox, enter?: Entrance): void {
  const columns = area.columns
  const lines = c.text.split("\n").flatMap((l) => (l === "" ? [""] : wrap(l, Math.max(8, columns - 4))))
  const rows = Math.min(area.rows, Math.max(3, lines.length) + 2)
  if (columns < 12 || rows < 3) return
  const r = entering(frame.rect, { x: area.x, y: area.y + area.rows - rows, columns, rows }, enter)
  for (let y = r.y; y < r.y + r.rows; y++) text(frame, r.x, y, " ".repeat(r.columns), ink(frame, {}), r)
  const inner = drawPanel(frame, r, {
    border: overlayBorder(enter),
    title: [{ text: fit(c.title, columns - 8), style: ink(frame, { fg: "accent", bold: true }) }],
    footer: [{ text: "ctrl+s save · esc keep draft", style: ink(frame, { fg: "dim" }) }],
  })
  const shown = lines.slice(Math.max(0, lines.length - inner.rows))
  let x = inner.x + 1
  shown.forEach((l, i) => {
    x = text(frame, inner.x + 1, inner.y + i, l, ink(frame, { fg: "text" }), inner)
  })
  if (c.text === "") text(frame, inner.x + 2, inner.y, "write a comment", ink(frame, { fg: "faint" }), inner)
  text(frame, x, inner.y + Math.max(0, shown.length - 1), "▏", ink(frame, { fg: "accent" }), inner)
}
