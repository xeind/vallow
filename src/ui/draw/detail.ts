// The Detail panel: what the selected finding is, its numbers, its notes and
// the code around it.
import { basename } from "node:path"
import { type Frame, type Rect, text, widthOf } from "tui"
import type { Session } from "../../core/types.ts"
import { selectedRow, type ViewState } from "../state.ts"
import { areaColor, identity, ink, mix, palette, type Role } from "../theme/roles.ts"
import { ancestryOf } from "./ancestry.ts"
import { drawPreview } from "./code.ts"
import { fit } from "./list.ts"
import { cloneNames, show } from "./model.ts"
import { drawPanel, type Segment } from "./panel.ts"

const KEY_W = 12

function tier(v: string, warn: number, bad: number): Role {
  const n = Number.parseFloat(v)
  return Number.isNaN(n) ? "text" : n >= bad ? "bad" : n >= warn ? "warn" : "text"
}

function wordRole(v: string): Role {
  const w = v.toLowerCase()
  if (["critical", "high", "severe", "both", "crap", "all"].includes(w) || w.endsWith("_crap")) return "bad"
  if (["moderate", "medium", "cyclomatic", "cognitive"].includes(w)) return "warn"
  return "text"
}

/** Colours a stat by what it means. Thresholds follow fallow's defaults (cyclomatic 20, cognitive 15). */
function statRole(key: string, v: string): Role {
  switch (key) {
    case "File":
    case "Clone":
      return "accent"
    case "Exceeded":
    case "Priority":
    case "Effort":
    case "Confidence":
      return wordRole(v)
    case "Trend":
      return v.toLowerCase() === "accelerating" ? "warn" : "text"
    case "Cyclomatic":
      return tier(v, 20, 40)
    case "Cognitive":
      return tier(v, 15, 30)
    case "Score":
      return tier(v, 10, 30)
    default:
      return "text"
  }
}

export interface DetailContext {
  session: Session
  view: ViewState
  /** Asks for a frame when something loaded in the background (ancestry). */
  redraw: () => void
}

export function drawDetail(frame: Frame, r: Rect, c: DetailContext): void {
  const row = selectedRow(c.session, c.view)
  const area = areaColor(c.view.panel) as `#${string}`
  const at = row?.at
  const where = at && at.path ? `${at.path}${at.line > 0 ? `:${at.line}` : ""}` : "Detail"
  const title: Segment[] = [{ text: fit(where, Math.max(8, r.columns - 8)), style: ink(frame, { fg: row ? "accent" : "dim" }) }]
  const footer: Segment[] = []
  if (at && at.path) {
    footer.push({ text: basename(at.path), style: ink(frame, { fg: "dim" }) })
    const off = c.view.previewScroll
    if (off !== 0) footer.push({ text: ` ${off > 0 ? "+" : ""}${off}`, style: ink(frame, { fg: "warn" }) })
  }
  const inner = drawPanel(frame, r, { border: palette.faint as `#${string}`, title, footer })
  if (inner.rows <= 0) return
  const box = { x: inner.x + 1, y: inner.y, columns: inner.columns - 2, rows: inner.rows }
  const end = box.y + box.rows
  if (!row || !at) {
    const msg = c.session.result ? "nothing selected" : ""
    text(frame, box.x, box.y, msg, ink(frame, { fg: "dim" }), box)
    return
  }
  const s = show(row, cloneNames(c.session))

  // heading: the finding's name on a chip tinted with its area's colour
  let y = box.y
  text(frame, box.x, y, ` ${fit(s.title, box.columns - 2)} `, ink(frame, { fg: "text", bg: mix(palette.surface, area, 0.28), bold: true }), box)
  y += 2

  // stats on a raised surface, a clean rectangle sized to the widest line;
  // at least four preview lines stay
  const stats = s.stats.slice(0, Math.max(0, Math.min(s.stats.length, end - y - 5)))
  const valW = Math.max(0, box.columns - KEY_W - 2)
  const tableW = Math.min(box.columns, stats.reduce((m, [, v]) => Math.max(m, KEY_W + widthOf(v) + 2), 0))
  for (const [k, v] of stats) {
    const line = { x: box.x, y, columns: tableW, rows: 1 }
    const role = statRole(k, v)
    text(frame, box.x, y, " ".repeat(tableW), ink(frame, { bg: "surface" }), line)
    text(frame, box.x + 1, y, k, ink(frame, { fg: "dim", bg: "surface" }), line)
    text(frame, box.x + 1 + KEY_W, y, fit(v, valW), ink(frame, { fg: role, bg: "surface", bold: role === "bad" }), line)
    y++
  }

  // a clone location says what it sits inside: Go v1's ancestry rows, as one breadcrumb
  if (row.finding.type === "clone" && row.depth === 1 && y + 6 < end) {
    const chain = ancestryOf(c.session.root, at, c.redraw)
    const tone = (identity[s.ident % identity.length] ?? palette.dim) as `#${string}`
    y++
    let x = text(frame, box.x, y, "inside ", ink(frame, { fg: "dim" }), box)
    if (!chain) text(frame, x, y, "…", ink(frame, { fg: "faint" }), box)
    else if (chain.length === 0) text(frame, x, y, "top level", ink(frame, { fg: "dim" }), box)
    else
      chain.forEach((a, i) => {
        if (i > 0) x = text(frame, x, y, " › ", ink(frame, { fg: "faint" }), box)
        x = text(frame, x, y, a.label, ink(frame, { fg: i === chain.length - 1 ? tone : "text" }), box)
      })
    y++
  }

  const notes = c.session.notes.filter((n) => n.findingId === row.finding.id)
  if (notes.length > 0 && y + 6 < end) {
    y++
    for (const n of notes.slice(0, 3)) {
      const agent = n.author === "agent"
      const x = text(frame, box.x, y, agent ? "◆ agent  " : "✎ you  ", ink(frame, { fg: agent ? "accent" : "warn" }), box)
      text(frame, x, y, n.body.split("\n")[0] ?? "", ink(frame, { fg: "text" }), box)
      y++
    }
  }

  y++
  if (y >= end) return
  // a complex function's bar runs the length of the function
  const f = row.finding
  const span = f.type === "complexity" && f.lineCount > 0 ? { ...at, endLine: at.line + f.lineCount - 1 } : at
  drawPreview(frame, { x: inner.x, y, columns: inner.columns, rows: end - y }, {
    root: c.session.root,
    at: span,
    offset: c.view.previewScroll,
    mark: area,
  })
}
