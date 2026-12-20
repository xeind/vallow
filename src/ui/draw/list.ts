// One area panel: the group chips, then the rows of the selected group.
import { type Frame, type Rect, text, truncate, widthOf } from "tui"
import type { Mark, Panel, Session } from "../../core/types.ts"
import { groupsOf, PANELS, rowsOf, selectedIndex, type ViewState } from "../state.ts"
import { areaColor, identity, ink, markColor, mix, palette, severityColor, type Role } from "../theme/roles.ts"
import { chipTitle, cloneNames, count as num, groupSummary, type Shown, show } from "./model.ts"
import { waveCells } from "../motion/wave.ts"
import { ghostsOf, type RowWork, workOf } from "./delegation.ts"
import { drawPanel, drawScrollbar, type Segment } from "./panel.ts"

export const PANEL_NAMES: Record<Panel, string> = { "dead-code": "Dead Code", dupes: "Dupes", health: "Health" }

/** The first row drawn: ux's offset, moved only as far as needed to keep the cursor on screen. */
export function firstVisible(offset: number, cursor: number, rows: number, length: number): number {
  const keep = Math.min(Math.max(offset, cursor - rows + 1), cursor)
  return Math.max(0, Math.min(keep, length - rows))
}

function chips(frame: Frame, r: Rect, session: Session, panel: Panel, active: number, focused: boolean): void {
  const groups = groupsOf(session, panel)
  if (groups.length === 0) return
  const on = focused ? ("selection" as const) : ("surface" as const)
  const parts = groups.map((g, i): Segment[] => {
    const { count, worst } = groupSummary(g)
    const sev = severityColor(worst)
    if (i === active)
      return [
        { text: ` ${chipTitle(g)} `, style: ink(frame, { fg: focused ? "onSelection" : "text", bg: on, bold: true }) },
        { text: num(count), style: ink(frame, { fg: worst ? sev : focused ? "onSelection" : "text", bg: on, bold: true }) },
        { text: " ", style: ink(frame, { bg: on }) },
        { text: " ", style: 0 },
      ]
    return [
      { text: `${chipTitle(g)} `, style: ink(frame, { fg: "dim" }) },
      { text: num(count), style: ink(frame, { fg: sev }) },
      { text: "  ", style: 0 },
    ]
  })
  const w = (s: Segment[]) => s.reduce((n, p) => n + widthOf(p.text), 0)
  // start late enough that the active chip shows
  let start = 0
  const upTo = (s: number) => parts.slice(s, active + 1).reduce((n, p) => n + w(p), 0)
  while (start < active && upTo(start) + 2 > r.columns) start++
  let x = r.x + 1
  if (start > 0) x = text(frame, x, r.y, "… ", ink(frame, { fg: "dim" }), r)
  for (let i = start; i < parts.length; i++) {
    const p = parts[i] ?? []
    if (x + w(p) > r.x + r.columns) {
      text(frame, x, r.y, "…", ink(frame, { fg: "dim" }), r)
      break
    }
    for (const s of p) x = text(frame, x, r.y, s.text, s.style, r)
  }
}

/** A path cut from the left, so the file name stays: "…/sections/ProjectGrid.tsx". */
export function truncatePath(path: string, columns: number): string {
  if (widthOf(path) <= columns) return path
  const parts = path.split("/")
  for (let i = 1; i < parts.length; i++) {
    const tail = `…/${parts.slice(i).join("/")}`
    if (widthOf(tail) <= columns) return tail
  }
  return truncate(parts.at(-1) ?? path, columns)
}

/** Paths keep their file name; other text, scoped package names (@scope/name) included, is cut at the end. */
export const fit = (s: string, columns: number): string =>
  s.includes("/") && !s.includes(" ") && !s.startsWith("@") ? truncatePath(s, columns) : truncate(s, columns)

function scoreRole(score: number | undefined, max: number): Role {
  if (score === undefined || max === 0) return "dim"
  return score >= (max * 2) / 3 ? "bad" : score >= max / 3 ? "warn" : "dim"
}

interface RowLook {
  ord: string
  noteW: number
  maxScore: number
  selected: boolean
  focused: boolean
  area: `#${string}`
  open: boolean
  /** An agent's mark on the finding: tints the row and shows its label. */
  mark: Mark | undefined
  /** Notes on the finding, and whether an agent wrote any. */
  notes: { count: number; agent: boolean }
  /** How bright the jump highlight is on this row, 0 to 1. */
  flash: number
  /** In a branch review, whether the branch added the finding; undefined outside one. */
  introduced: boolean | undefined
  /** An agent working on the finding, or one that tried and left it. */
  work: RowWork | undefined
}

function rowBackground(l: RowLook): `#${string}` | undefined {
  let bg: `#${string}` | undefined = l.selected
    ? ((l.focused ? palette.selection : palette.surface) as `#${string}`)
    : l.mark
      ? mix(palette.surface, markColor(l.mark.tone), 0.22)
      : undefined
  if (l.flash > 0.01) bg = mix(bg ?? palette.surface, palette.accent, 0.55 * l.flash)
  return bg
}

function drawRow(frame: Frame, x: number, y: number, w: number, s: Shown, depth: number, l: RowLook): void {
  const bg = rowBackground(l)
  const strong = l.selected
  const base = ink(frame, { fg: strong && l.focused ? "onSelection" : "text", ...(bg ? { bg } : {}), bold: strong })
  const on = (fg: Role | `#${string}`, bold = false) => ink(frame, { fg, ...(bg ? { bg } : {}), bold: bold || strong })
  const clip = { x, y, columns: w, rows: 1 }
  if (bg) text(frame, x, y, " ".repeat(w), base, clip)

  // a bar marks the focused panel's selection in the area's colour, and a
  // marked row in its tone
  const bar = l.selected && l.focused ? l.area : l.mark ? markColor(l.mark.tone) : undefined
  let cx = text(frame, x, y, bar ? "▌" : " ", on(bar ?? "dim"), clip)
  cx = text(frame, cx, y, l.ord, bg ? base : ink(frame, { fg: "faint" }), clip)
  cx = text(frame, cx, y, depth === 0 && l.introduced ? "+" : " ", on("warn", true), clip)
  cx = text(frame, cx, y, depth === 0 && s.severity > 0 ? "●" : " ", on(severityColor(s.severity)), clip)
  cx = text(frame, cx, y, " ", base, clip)
  const tone = s.ident >= 0 ? ((identity[s.ident % identity.length] ?? palette.dim) as `#${string}`) : ("dim" as const)
  const marker = s.folds ? (l.open ? "▾ " : "▸ ") : s.glyph
  cx = text(frame, cx, y, marker, on(tone), clip)

  // badges sit between the title and the note column: the mark's label, then ◆N
  const badges: { text: string; style: number }[] = []
  if (l.mark?.label) badges.push({ text: ` ${l.mark.label} `, style: ink(frame, { fg: palette.surface as `#${string}`, bg: markColor(l.mark.tone), bold: true }) })
  if (l.work?.state === "working") {
    // a small wave beside the agent's name while it works
    const wave = waveCells(frame.time / 1000, 3).map((w) => w.glyph).join("")
    badges.push({ text: `${wave} ${l.work.agent}`, style: on("accent", true) })
  } else if (l.work?.state === "remaining") badges.push({ text: `✗ ${l.work.agent}`, style: on("bad", true) })
  if (l.notes.count > 0) badges.push({ text: `◆${l.notes.count}`, style: on(l.notes.agent ? "accent" : "warn", true) })
  // a short row keeps its title: the label goes first, the tint and bar still show the tone
  const fixedW = x + w - cx - (l.noteW > 0 ? l.noteW + 2 : 1)
  const want = Math.min(widthOf(s.title), 12)
  if (l.mark?.label && fixedW - badges.reduce((n, b) => n + widthOf(b.text) + 1, 0) < want) badges.shift()
  const badgeW = badges.reduce((n, b) => n + widthOf(b.text) + 1, 0)
  const room = x + w - cx - (l.noteW > 0 ? l.noteW + 2 : 1) - badgeW
  // what the branch inherited draws dim, so what it added stands out
  const titleStyle = l.introduced === false && !l.selected ? on("dim") : s.folds && !l.selected ? on(tone) : base
  const titleEnd = text(frame, cx, y, fit(s.title, Math.max(1, room)), titleStyle, clip)
  let bx = Math.max(titleEnd + 1, x + w - (l.noteW > 0 ? l.noteW + 2 : 1) - badgeW)
  for (const b of badges) bx = text(frame, bx, y, b.text, b.style, clip) + 1
  if (l.noteW > 0) {
    const note = fit(s.note, l.noteW)
    text(frame, x + w - 1 - widthOf(note), y, note, ink(frame, { fg: scoreRole(s.score, l.maxScore), ...(bg ? { bg } : {}) }), clip)
  }
}

export interface ListContext {
  session: Session
  view: ViewState
  /** The row the selection last jumped to, and how bright its highlight is. */
  flash: { findingId: string; level: number }
  /** Wall clock in ms, for ghosts of fixed findings. */
  now: number
  /** Stacked layout: this panel's title names all three, so the others can be reached. */
  tabs?: boolean
  /** Whether the list just moved: its scrollbar shows. */
  scrolling?: boolean
}

const SHORT_NAMES: Record<Panel, string> = { "dead-code": "Dead", dupes: "Dupes", health: "Health" }

export interface Tab {
  panel: Panel
  /** "1 Dead Code", "1 Dead" or "1". */
  name: string
  count: string
  /** Columns before the name: the separator, or 0 for the first. */
  gap: number
}

/** The three panels as tabs in one title, long names, short ones, or numbers: whichever fits. */
export function panelTabs(session: Session, columns: number): Tab[] {
  const count = (p: Panel) => num(groupsOf(session, p).reduce((n, g) => n + g.findings.length, 0))
  const build = (name: (p: Panel) => string, sep: number): Tab[] =>
    PANELS.map((p, i) => ({ panel: p, name: `${i + 1}${name(p)}`, count: ` ${count(p)}`, gap: i > 0 ? sep : 0 }))
  const width = (t: Tab[]) => t.reduce((n, x) => n + x.gap + widthOf(x.name) + widthOf(x.count), 0)
  for (const t of [build((p) => ` ${PANEL_NAMES[p]}`, 3), build((p) => ` ${SHORT_NAMES[p]}`, 3)]) if (width(t) <= columns) return t
  return build(() => "", 1)
}

/** Columns of the title the tabs start at, after "╭─ ". */
export const TABS_INDENT = 3

function tabSegments(frame: Frame, tabs: Tab[], focused: Panel): Segment[] {
  return tabs.flatMap((t): Segment[] => [
    ...(t.gap > 0 ? [{ text: t.gap === 3 ? " · " : " ", style: ink(frame, { fg: "faint" }) }] : []),
    { text: t.name, style: ink(frame, { fg: t.panel === focused ? (areaColor(t.panel) as `#${string}`) : "dim", bold: t.panel === focused }) },
    { text: t.count, style: ink(frame, { fg: t.panel === focused ? "text" : "dim" }) },
  ])
}

/** Draws one area panel in r. */
export function drawAreaPanel(frame: Frame, r: Rect, panel: Panel, c: ListContext): void {
  const { session, view } = c
  const focused = view.panel === panel
  const groups = groupsOf(session, panel)
  const gi = Math.max(0, Math.min(view.panels[panel].group, groups.length - 1))
  const rows = rowsOf(session, view, panel)
  const cursor = selectedIndex(session, view, panel)
  const area = areaColor(panel) as `#${string}`
  const total = groups.reduce((n, g) => n + g.findings.length, 0)

  const title: Segment[] = c.tabs
    ? tabSegments(frame, panelTabs(session, r.columns - 6), panel)
    : [
        { text: `${PANELS.indexOf(panel) + 1} ${PANEL_NAMES[panel]}`, style: ink(frame, { fg: area, bold: focused }) },
        { text: `  ${num(total)}`, style: ink(frame, { fg: "dim" }) },
      ]
  if (focused && (view.filter.text || view.filter.editing))
    title.push({ text: `  /${view.filter.text}${view.filter.editing ? "▌" : ""}`, style: ink(frame, { fg: "accent" }) })
  const score = session.result?.healthScore
  if (panel === "health" && score) {
    const role = score.score >= 80 ? "good" : score.score >= 60 ? "warn" : "bad"
    title.push({ text: `  ● ${score.score} ${score.grade}`, style: ink(frame, { fg: role }) })
  }
  const footer: Segment[] =
    focused && rows.length > 0 ? [{ text: `${num(cursor + 1)} of ${num(rows.length)}`, style: ink(frame, { fg: "dim" }) }] : []
  const inner = drawPanel(frame, r, { border: focused ? area : (palette.faint as `#${string}`), title, footer })
  if (inner.rows <= 0) return

  chips(frame, { ...inner, rows: 1 }, session, panel, gi, focused)
  const list = { x: inner.x, y: inner.y + 1, columns: inner.columns, rows: inner.rows - 1 }
  if (list.rows <= 0) return

  if (rows.length === 0) {
    if (drawGhosts(frame, list, list.y, session, panel, c.now, 1)) return
    const run = session.run.state
    const [msg, role]: [string, Role] =
      run === "running" && !session.result
        ? ["running fallow…", "dim"]
        : run === "failed" && !session.result
          ? ["fallow failed: see the status line", "bad"]
          : focused && view.filter.text
            ? ["no matches", "dim"]
            : view.introducedOnly && session.result?.audit && groups.length > 0
              ? ["✓ nothing introduced here · i shows inherited", "good"]
            : !session.result
              ? ["", "dim"]
              : ["✓ no findings", "good"]
    text(frame, list.x + 1, list.y, msg, ink(frame, { fg: role }), list)
    return
  }

  const names = cloneNames(session)
  const shown = rows.map((row) => show(row, names))
  // ordinals count findings; a clone's locations get glyphs, not numbers
  const ords: string[] = []
  let parents = 0
  for (const row of rows) ords.push(row.depth === 0 ? String(++parents) : "")
  const numW = String(Math.max(parents, 1)).length
  const noteW = Math.min(
    shown.reduce((m, s) => Math.max(m, widthOf(s.note)), 0),
    Math.floor(list.columns * 0.4),
  )
  const maxScore = shown.reduce((m, s) => Math.max(m, s.score ?? 0), 0)
  // marks and notes belong to the finding row, not to a clone's locations
  const marks = new Map(session.marks.map((m) => [m.findingId, m]))
  const notes = new Map<string, { count: number; agent: boolean }>()
  for (const n of session.notes) {
    if (n.author === "agent" && !view.agentNotesShown) continue
    const t = notes.get(n.findingId) ?? { count: 0, agent: false }
    notes.set(n.findingId, { count: t.count + 1, agent: t.agent || n.author === "agent" })
  }
  const audit = session.result?.audit
  const introduced = audit ? new Set(audit.introduced) : undefined
  const work = workOf(session)
  const start = firstVisible(view.panels[panel].offset, cursor, list.rows, rows.length)
  for (let i = start; i < Math.min(rows.length, start + list.rows); i++) {
    const row = rows[i]
    const s = shown[i]
    if (!row || !s) continue
    drawRow(frame, list.x, list.y + i - start, list.columns, s, row.depth, {
      ord: (ords[i] ?? "").padStart(numW),
      noteW,
      maxScore,
      selected: i === cursor,
      focused,
      area,
      open: view.expanded.includes(row.finding.id),
      mark: row.depth === 0 ? marks.get(row.finding.id) : undefined,
      notes: (row.depth === 0 && notes.get(row.finding.id)) || { count: 0, agent: false },
      flash: row.depth === 0 && c.flash.findingId === row.finding.id ? c.flash.level : 0,
      introduced: introduced?.has(row.finding.id),
      work: row.depth === 0 ? work.get(row.finding.id) : undefined,
    })
  }

  if (c.scrolling) drawScrollbar(frame, r.x + r.columns - 1, list.y, list.rows, rows.length, start + 1, Math.min(list.rows, rows.length), area)
  drawGhosts(frame, list, list.y + Math.min(rows.length - start, list.rows), session, panel, c.now, numW)
}

/** Fixed by an agent: ghost rows under the list settle to ✓ and fade out. True when any was drawn. */
function drawGhosts(frame: Frame, list: Rect, top: number, session: Session, panel: Panel, now: number, numW: number): boolean {
  const ghosts = ghostsOf(session, panel, now)
  const names = cloneNames(session)
  let gy = top
  for (const g of ghosts) {
    if (gy >= list.y + list.rows) break
    const fg = mix(palette.faint, palette.good, g.life)
    const clip = { x: list.x, y: gy, columns: list.columns, rows: 1 }
    const title = show({ finding: g.finding, at: g.finding.at, depth: 0 }, names).title
    const tail = `fixed by ${g.agent} · ${duration(g.tookMs)}`
    const x = text(frame, list.x + 1 + numW, gy, " ✓ ", ink(frame, { fg, bold: true }), clip)
    // the title comes first; the tail shows only where it fits beside it
    const end = text(frame, x, gy, fit(title, Math.max(1, list.columns - (x - list.x) - 1)), ink(frame, { fg, strikethrough: true }), clip)
    const tx = list.x + list.columns - 1 - widthOf(tail)
    if (tx >= end + 2) text(frame, tx, gy, tail, ink(frame, { fg }), clip)
    gy++
  }
  if (ghosts.length > 0) frame.animate()
  return ghosts.length > 0
}

function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`
}
