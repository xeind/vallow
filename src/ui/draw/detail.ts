// The Detail panel: what the selected finding is, its numbers, its notes and
// the code around it.
import { basename } from "node:path"
import { type Frame, type Rect, text, widthOf, wrap } from "tui"
import type { Session } from "../../core/types.ts"
import { comparedCopies, selectedRow, type ViewState } from "../state.ts"
import { areaColor, identity, ink, markColor, mix, palette, type Role } from "../theme/roles.ts"
import { ancestryOf } from "./ancestry.ts"
import { drawPreview } from "./code.ts"
import { drawCompare } from "./compare.ts"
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
    case "Severity":
      return v === "critical" ? "bad" : v === "high" ? "warn" : "text"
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
  /** Wall clock in ms, for the age of notes. */
  now: number
}

/** "just now", "5m ago", "3h ago", "2d ago". */
export function ago(iso: string, now: number): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000)
  if (!Number.isFinite(s) || s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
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
  const mark = row.depth === 0 ? c.session.marks.find((m) => m.findingId === row.finding.id) : undefined
  const markW = mark ? widthOf(mark.label ?? mark.tone) + 3 : 0
  const hx = text(frame, box.x, y, ` ${fit(s.title, box.columns - 2 - markW)} `, ink(frame, { fg: "text", bg: mix(palette.surface, area, 0.28), bold: true }), box)
  if (mark)
    text(frame, hx + 1, y, ` ${mark.label ?? mark.tone} `, ink(frame, { fg: palette.surface as `#${string}`, bg: markColor(mark.tone), bold: true }), box)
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

  // the note thread, newest last; when it does not fit, the oldest go first
  const notes = c.session.notes.filter(
    (n) => n.findingId === row.finding.id && (n.author === "user" || c.view.agentNotesShown),
  )
  if (notes.length > 0 && y + 7 < end) {
    y++
    const blocks = notes.map((n) => ({ n, body: wrap(n.body, Math.max(8, box.columns - 2)) }))
    const budget = end - y - 5
    const shown: typeof blocks = []
    let used = 1
    for (const b of [...blocks].reverse()) {
      const h = 1 + b.body.length
      if (used + h > budget && shown.length > 0) break
      shown.unshift({ ...b, body: b.body.slice(0, Math.max(1, budget - used - 1)) })
      used += h
    }
    const hidden = notes.length - shown.length
    text(frame, box.x, y++, `Notes ${notes.length}${hidden > 0 ? ` · ${hidden} earlier` : ""}`, ink(frame, { fg: "dim", bold: true }), box)
    for (const { n, body } of shown) {
      const agent = n.author === "agent"
      const role = agent ? "accent" : "warn"
      const x = text(frame, box.x, y, agent ? "◆ agent" : "✎ you", ink(frame, { fg: role, bold: true }), box)
      text(frame, x, y++, `  ${ago(n.createdAt, c.now)}`, ink(frame, { fg: "dim" }), box)
      for (const line of body) {
        if (y >= end - 4) break
        text(frame, box.x, y, "│ ", ink(frame, { fg: role }), box)
        text(frame, box.x + 2, y++, line, ink(frame, { fg: "text" }), box)
      }
    }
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

  y++
  if (y >= end) return
  const copies = comparedCopies(c.session, c.view)
  if (copies) {
    const tone = (identity[s.ident % identity.length] ?? palette.dim) as `#${string}`
    drawCompare(frame, { x: inner.x, y, columns: inner.columns, rows: end - y }, {
      root: c.session.root,
      copies,
      offset: c.view.previewScroll,
      tone,
    })
    return
  }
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
