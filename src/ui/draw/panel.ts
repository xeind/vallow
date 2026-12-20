// A rounded box with its title in the top edge and a footer in the bottom
// edge, lazygit style:
//
//   ╭─ 2 Dupes  4 ──────────╮
//   │ …                     │
//   ╰──────────── 3 of 41 ──╯
import { type Frame, type Rect, text, widthOf } from "tui"
import { ink } from "../theme/roles.ts"

export interface Segment {
  text: string
  style: number
}

export interface PanelOptions {
  /** Border colour: the area's colour when focused, faint at rest. */
  border: `#${string}`
  title: Segment[]
  footer?: Segment[]
}

const width = (segs: Segment[]) => segs.reduce((w, s) => w + widthOf(s.text), 0)

function segments(frame: Frame, x: number, y: number, segs: Segment[], clip: Rect): number {
  for (const s of segs) x = text(frame, x, y, s.text, s.style, clip)
  return x
}

/** Draws the box and returns the rect inside it. */
export function drawPanel(frame: Frame, r: Rect, o: PanelOptions): Rect {
  if (r.columns < 4 || r.rows < 2) return { x: r.x, y: r.y, columns: 0, rows: 0 }
  const b = ink(frame, { fg: o.border })
  const right = r.x + r.columns - 1
  const bottom = r.y + r.rows - 1
  const edge = (n: number) => "─".repeat(Math.max(0, n))

  // top: ╭─ title ───╮, the title dropped whole when it does not fit
  const fits = width(o.title) + 3 <= r.columns - 2
  let x = text(frame, r.x, r.y, "╭─", b)
  if (fits) {
    x = text(frame, x, r.y, " ", b)
    x = segments(frame, x, r.y, o.title, r)
    x = text(frame, x, r.y, " ", b)
  }
  text(frame, x, r.y, edge(right - x), b)
  text(frame, right, r.y, "╮", b)

  for (let y = r.y + 1; y < bottom; y++) {
    text(frame, r.x, y, "│", b)
    text(frame, right, y, "│", b)
  }

  const foot = o.footer ?? []
  const fw = width(foot)
  text(frame, r.x, bottom, "╰", b)
  if (fw > 0 && fw + 4 <= r.columns - 2) {
    const start = right - 2 - fw - 1
    text(frame, r.x + 1, bottom, edge(start - r.x - 1), b)
    text(frame, start, bottom, " ", b)
    segments(frame, start + 1, bottom, foot, r)
    text(frame, start + 1 + fw, bottom, " ─", b)
  } else {
    text(frame, r.x + 1, bottom, edge(r.columns - 2), b)
  }
  text(frame, right, bottom, "╯", b)
  return { x: r.x + 1, y: r.y + 1, columns: r.columns - 2, rows: r.rows - 2 }
}

/** A scrollbar thumb over a border column; `start` counts from 1. */
export function drawScrollbar(frame: Frame, x: number, top: number, rows: number, total: number, start: number, shown: number, color: `#${string}`): void {
  if (rows <= 0 || total <= shown) return
  const size = Math.max(1, Math.round((rows * shown) / total))
  const pos = Math.round(((start - 1) / Math.max(1, total - shown)) * (rows - size))
  const style = ink(frame, { fg: color })
  for (let i = 0; i < size; i++) text(frame, x, top + Math.min(rows - 1, pos + i), "┃", style)
}
