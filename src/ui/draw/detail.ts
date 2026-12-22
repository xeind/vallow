// The Detail panel: what the selected finding is, its numbers, its notes and
// the code around it.
import { basename } from "node:path"
import { type Frame, type Rect, text, widthOf, wrap } from "tui"
import { isDegraded, type Session } from "../../core/types.ts"
import type { FirstScreen } from "../flows/first_minute.ts"
import { lastSeen } from "./delegation.ts"
import { comparedCopies, goneThreads, selectedRow, threadNotes, type ViewState } from "../state.ts"
import { areaColor, identity, ink, markColor, mix, onColor, palette, type Role } from "../theme/roles.ts"
import { ancestryOf } from "./ancestry.ts"
import { drawPreview } from "./code.ts"
import { drawCompare } from "./compare.ts"
import { fit } from "./list.ts"
import { cloneNames, human, show } from "./model.ts"
import { drawPanel, drawScrollbar, type Segment } from "./panel.ts"
import { drawThread, goneName, goneSummary } from "./thread.ts"

const KEY_W = 12
/** Under this many rows Detail cannot hold stats and a thread: thread mode shows the thread alone. */
const THREAD_FIRST_BELOW = 20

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
  /** Whether the preview scrolled in the last moment: its scrollbar shows. */
  scrolling?: boolean
  /** False when the notes column shows the thread instead. */
  thread?: boolean
  /** Thread mode shows the thread alone, whatever the height: the stacked layout. */
  threadFirst?: boolean
  /** What to say instead of an empty list (ux's firstScreen), with the user's keys for its next steps. */
  first?: { screen: FirstScreen; next: { keys: string; label: string }[] }
}

const FIRST_ROLE: Record<FirstScreen["kind"], Role> = { clean: "good", "fallow-missing": "bad", failed: "bad", "no-project": "warn" }

/** The first-screen state: its title, what happened, and the keys for the next step. Returns the next free row. */
function drawFirst(frame: Frame, box: Rect, first: NonNullable<DetailContext["first"]>): number {
  const end = box.y + box.rows
  const { screen, next } = first
  let y = box.y
  const mark = screen.kind === "clean" ? "✓" : screen.kind === "no-project" ? "!" : "✗"
  text(frame, box.x, y++, fit(`${mark} ${screen.title}`, box.columns), ink(frame, { fg: FIRST_ROLE[screen.kind], bold: true }), box)
  y++
  for (const para of screen.lines) {
    for (const line of wrap(para, Math.max(8, box.columns))) {
      if (y >= end) return y
      text(frame, box.x, y++, line, ink(frame, { fg: "text" }), box)
    }
  }
  if (next.length === 0 || y + 1 >= end) return y
  y++
  let x = box.x
  for (const n of next) {
    const w = widthOf(n.keys) + 2 + widthOf(n.label) + 3
    if (x > box.x && x + w > box.x + box.columns) {
      x = box.x
      if (++y >= end) return y
    }
    x = text(frame, x, y, ` ${n.keys} `, ink(frame, { fg: "accent", bg: "surface", bold: true }), box)
    x = text(frame, x, y, ` ${n.label}   `, ink(frame, { fg: "dim" }), box)
  }
  return y + 1
}

const isPath = (v: string): boolean => v.includes("/") && !v.includes(" ")

/** A path in lines of at most `columns`, broken after a slash where it can, mid-name where it must. */
export function wrapPath(path: string, columns: number): string[] {
  const lines: string[] = []
  let line = ""
  for (const piece of path.split(/(?<=\/)/)) {
    if (line && widthOf(line + piece) > columns) {
      lines.push(line)
      line = ""
    }
    line += piece
    while (widthOf(line) > columns) {
      lines.push(line.slice(0, columns))
      line = line.slice(columns)
    }
  }
  if (line) lines.push(line)
  return lines
}

/** "just now", "5m ago", "3h ago", "2d ago". */
export function ago(iso: string, now: number): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000)
  if (!Number.isFinite(s) || s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

function drawGoneThread(frame: Frame, box: Rect, c: DetailContext, t: { findingId: string; index: number }): void {
  const end = box.y + box.rows
  let y = box.y
  const degradedRun = c.session.result ? isDegraded(c.session.result) : false
  const [chip, tone] = degradedRun ? [" ? missing ", "warn" as const] : [" ✓ fixed ", "good" as const]
  const hx = text(frame, box.x, y, chip, ink(frame, { fg: tone, bg: mix(palette.surface, palette[tone], 0.2), bold: true }), box)
  text(frame, hx + 1, y++, fit(goneName(c.session, c.view, t.findingId), box.columns - (hx - box.x) - 1), ink(frame, { fg: "text", bold: true }), box)
  const why = degradedRun
    ? "missing from this run, which was incomplete: it may come back."
    : "fallow no longer reports this finding; its comments stay."
  for (const line of wrap(why, Math.max(8, box.columns))) text(frame, box.x, y++, line, ink(frame, { fg: degradedRun ? "warn" : "dim" }), box)
  y++
  drawThread(frame, box, y, end, { notes: threadNotes(c.session, c.view, t.findingId), now: c.now, selected: t.index })
}

export function drawDetail(frame: Frame, r: Rect, c: DetailContext): void {
  // thread mode on a finding that left the result: the box is about that finding, not the selected row (review-6 P25)
  const gone = c.view.thread && goneThreads(c.session, c.view).includes(c.view.thread.findingId) ? c.view.thread : undefined
  const row = gone ? undefined : selectedRow(c.session, c.view)
  const area = areaColor(c.view.panel) as `#${string}`
  const at = gone ? lastSeen(gone.findingId)?.at : row?.at
  const where = at && at.path ? `${at.path}${at.line > 0 ? `:${at.line}` : ""}` : gone ? "fixed finding" : "Detail"
  const title: Segment[] = [{ text: fit(where, Math.max(8, r.columns - 8)), style: ink(frame, { fg: row || gone ? "accent" : "dim" }) }]
  const footer: Segment[] = []
  if (at && at.path && !gone) {
    footer.push({ text: basename(at.path), style: ink(frame, { fg: "dim" }) })
    const off = c.view.previewScroll
    if (off !== 0) footer.push({ text: ` ${off > 0 ? "+" : ""}${off}`, style: ink(frame, { fg: "warn" }) })
  }
  const inner = drawPanel(frame, r, { border: palette.faint as `#${string}`, title, footer })
  if (inner.rows <= 0) return
  const box = { x: inner.x + 1, y: inner.y, columns: inner.columns - 2, rows: inner.rows }
  const end = box.y + box.rows
  const warnings = (c.session.result?.diagnostics ?? []).filter((d) => d.degradesAnalysis)
  if (gone) return drawGoneThread(frame, box, c, gone)
  if (!row || !at) {
    let y = box.y
    if (c.first) y = drawFirst(frame, box, c.first)
    else text(frame, box.x, y++, c.session.result ? "nothing selected" : "", ink(frame, { fg: "dim" }), box)
    // comments on fixed findings stay reachable from here (review-3 D4)
    const summary = goneSummary(c.session, c.view)
    if (summary && y + 1 < end) {
      y++
      const x = text(frame, box.x, y, summary.text, ink(frame, { fg: summary.open > 0 ? "warn" : "good", bold: true }), box)
      text(frame, x, y++, " · t reads them", ink(frame, { fg: "dim" }), box)
    }
    // with nothing to show, fallow's warnings say why the list may be short
    y++
    for (const d of warnings) {
      if (y >= end) break
      text(frame, box.x, y++, `⚠ ${d.path ?? "."} · ${human(d.code)}`, ink(frame, { fg: "warn", bold: true }), box)
      for (const line of wrap(d.message, Math.max(8, box.columns - 2))) {
        if (y >= end) break
        text(frame, box.x + 2, y++, line, ink(frame, { fg: "dim" }), box)
      }
      y++
    }
    return
  }
  const s = show(row, cloneNames(c.session))

  // heading: the finding's name on a chip tinted with its area's colour
  let y = box.y
  const mark = row.depth === 0 ? c.session.marks.find((m) => m.findingId === row.finding.id) : undefined
  const markW = mark ? widthOf(mark.label ?? mark.tone) + 3 : 0
  const hx = text(frame, box.x, y, ` ${fit(s.title, box.columns - 2 - markW)} `, ink(frame, { fg: "text", bg: mix(palette.surface, area, 0.28), bold: true }), box)
  if (mark)
    text(frame, hx + 1, y, ` ${mark.label ?? mark.tone} `, ink(frame, { fg: onColor(markColor(mark.tone)), bg: markColor(mark.tone), bold: true }), box)
  // one line on fallow's warnings: this finding's file may not have been read
  // a pane too short for it leaves the warning to the header
  if (warnings.length > 0 && box.rows >= 4 && y + 1 < end) {
    const first = warnings[0]
    const more = warnings.length > 1 ? ` (+${warnings.length - 1})` : ""
    text(frame, box.x + 1, y + 1, fit(`⚠ analysis incomplete: ${first?.path ?? "."} · ${human(first?.code ?? "")}${more}`, box.columns - 1), ink(frame, { fg: "warn" }), box)
    y += 1
    // what it means, for someone meeting it on a first run: it is no reason to stop
    if (box.rows >= 16 && y + 1 < end) {
      const fix = warnings.some((w) => w.code === "node-modules-missing") ? " Install dependencies for a full run." : ""
      for (const line of wrap(`Some findings may be missing; fine for a first look.${fix}`, Math.max(8, box.columns - 3)).slice(0, 2)) {
        if (y + 1 >= end) break
        text(frame, box.x + 3, y + 1, line, ink(frame, { fg: "dim" }), box)
        y += 1
      }
    }
  }

  // thread mode in a short Detail (the stacked layout): the thread takes the
  // place of the stats and the code, so the comments can be read (review-5 F1)
  const threadMode = c.view.thread?.findingId === row.finding.id ? c.view.thread : undefined
  if (threadMode && (c.threadFirst || box.rows < THREAD_FIRST_BELOW)) {
    const notes = threadNotes(c.session, c.view, row.finding.id)
    y += 1
    if (y + 1 >= end || notes.length === 0) return
    const head = y++
    const r = drawThread(frame, box, y, end, { notes, now: c.now, selected: threadMode.index })
    text(frame, box.x, head, `Comments ${notes.length}${r.hidden > 0 ? ` · ${r.hidden} earlier` : ""}`, ink(frame, { fg: "dim", bold: true }), box)
    return
  }

  // a short panel gives one summary line instead of the table: the first stat
  if (box.rows < 8) {
    const [k, v] = s.stats[0] ?? ["", ""]
    if (k && y + 1 < end) {
      const x = text(frame, box.x + 1, y + 1, `${k} `, ink(frame, { fg: "dim" }), box)
      text(frame, x, y + 1, fit(v, box.x + box.columns - x), ink(frame, { fg: statRole(k, v) }), box)
    }
    if (y + 3 < end)
      drawPreview(frame, { x: inner.x, y: y + 3, columns: inner.columns, rows: end - y - 3 }, { root: c.session.root, at, offset: c.view.previewScroll, mark: area })
    return
  }
  y += 2

  // stats on a raised surface, a clean rectangle sized to the widest line;
  // at least four preview lines stay
  const stats = s.stats.slice(0, Math.max(0, Math.min(s.stats.length, end - y - 5)))
  const valW = Math.max(0, box.columns - KEY_W - 2)
  const tableW = Math.min(box.columns, stats.reduce((m, [, v]) => Math.max(m, KEY_W + widthOf(v) + 2), 0))
  for (const [k, v] of stats) {
    const role = statRole(k, v)
    // a long path wraps at its slashes, so the directory and the extension both show
    const parts = isPath(v) && widthOf(v) > valW ? wrapPath(v, valW).slice(0, Math.max(1, end - y - 5)) : [fit(v, valW)]
    parts.forEach((part, i) => {
      const line = { x: box.x, y, columns: tableW, rows: 1 }
      text(frame, box.x, y, " ".repeat(tableW), ink(frame, { bg: "surface" }), line)
      if (i === 0) text(frame, box.x + 1, y, k, ink(frame, { fg: "dim", bg: "surface" }), line)
      text(frame, box.x + 1 + KEY_W, y, part, ink(frame, { fg: role, bg: "surface", bold: role === "bad" }), line)
      y++
    })
  }

  // the comment threads; in thread mode they take the room the preview had
  const notes = threadNotes(c.session, c.view, row.finding.id)
  const mode = c.view.thread
  const selected = mode?.findingId === row.finding.id ? mode.index : undefined
  if ((c.thread !== false || selected !== undefined) && notes.length > 0 && y + 7 < end) {
    y++
    const head = y++
    const stop = selected !== undefined ? end : end - 4
    const r = drawThread(frame, box, y, stop, { notes, now: c.now, ...(selected !== undefined ? { selected } : {}) })
    const label = `Comments ${notes.length}${r.hidden > 0 ? ` · ${r.hidden} earlier` : ""}`
    text(frame, box.x, head, label, ink(frame, { fg: "dim", bold: true }), box)
    y = r.y
    if (selected !== undefined) return
  } else if (c.thread !== false && notes.length > 0 && y + 3 < end) {
    // no room for the thread beside the code: say it is there, and how to read it
    y++
    const mine = notes.some((n) => n.author === "user")
    const label = `${mine ? "✎" : "◆"} ${notes.length} comment${notes.length === 1 ? "" : "s"}`
    const x = text(frame, box.x, y, label, ink(frame, { fg: mine ? "warn" : "accent", bold: true }), box)
    text(frame, x, y++, " · t reads the thread", ink(frame, { fg: "dim" }), box)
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
  const shown = drawPreview(frame, { x: inner.x, y, columns: inner.columns, rows: end - y }, {
    root: c.session.root,
    at: span,
    offset: c.view.previewScroll,
    mark: area,
    // what the top line sits inside, from the same tree-sitter walk as a clone's ancestry
    sticky: (line) => ancestryOf(c.session.root, { path: at.path, line, endLine: line }, c.redraw)?.at(-1)?.label ?? "",
  })
  if (shown && c.scrolling) drawScrollbar(frame, r.x + r.columns - 1, shown.top, shown.rows, shown.total, shown.start, shown.rows, area)
}
