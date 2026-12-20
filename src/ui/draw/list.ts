// One area panel: the group chips, then the rows of the selected group.
import { type Frame, type Rect, text, truncate, widthOf } from "tui"
import type { Panel, Session } from "../../core/types.ts"
import { groupsOf, PANELS, rowsOf, selectedIndex, type ViewState } from "../state.ts"
import { areaColor, identity, ink, palette, severityColor, type Role } from "../theme/roles.ts"
import { chipTitle, cloneNames, groupSummary, type Shown, show } from "./model.ts"
import { drawPanel, type Segment } from "./panel.ts"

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
        { text: String(count), style: ink(frame, { fg: worst ? sev : focused ? "onSelection" : "text", bg: on, bold: true }) },
        { text: " ", style: ink(frame, { bg: on }) },
        { text: " ", style: 0 },
      ]
    return [
      { text: `${chipTitle(g)} `, style: ink(frame, { fg: "dim" }) },
      { text: String(count), style: ink(frame, { fg: sev }) },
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

/** Paths keep their file name; other text is cut at the end. */
export const fit = (s: string, columns: number): string =>
  s.includes("/") && !s.includes(" ") ? truncatePath(s, columns) : truncate(s, columns)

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
}

function drawRow(frame: Frame, x: number, y: number, w: number, s: Shown, depth: number, l: RowLook): void {
  const bg = l.selected ? (l.focused ? "selection" : "surface") : undefined
  const base = bg ? ink(frame, { fg: l.focused ? "onSelection" : "text", bg, bold: true }) : ink(frame, { fg: "text" })
  const on = (fg: Role | `#${string}`, bold = false) => ink(frame, { fg, ...(bg ? { bg } : {}), bold: bold || !!bg })
  const clip = { x, y, columns: w, rows: 1 }
  if (bg) text(frame, x, y, " ".repeat(w), base, clip)

  // a bar in the area's colour marks the focused panel's selection
  let cx = text(frame, x, y, l.selected && l.focused ? "▌" : " ", on(l.area), clip)
  cx = text(frame, cx, y, l.ord, bg ? base : ink(frame, { fg: "faint" }), clip)
  cx = text(frame, cx, y, " ", base, clip)
  cx = text(frame, cx, y, depth === 0 && s.severity > 0 ? "●" : " ", on(severityColor(s.severity)), clip)
  cx = text(frame, cx, y, " ", base, clip)
  const tone = s.ident >= 0 ? ((identity[s.ident % identity.length] ?? palette.dim) as `#${string}`) : ("dim" as const)
  const marker = s.folds ? (l.open ? "▾ " : "▸ ") : s.glyph
  cx = text(frame, cx, y, marker, on(tone), clip)

  const room = x + w - cx - (l.noteW > 0 ? l.noteW + 2 : 1)
  text(frame, cx, y, fit(s.title, Math.max(1, room)), s.folds && !bg ? on(tone) : base, clip)
  if (l.noteW > 0) {
    const note = fit(s.note, l.noteW)
    text(frame, x + w - 1 - widthOf(note), y, note, on(scoreRole(s.score, l.maxScore), false), clip)
  }
}

export interface ListContext {
  session: Session
  view: ViewState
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

  const title: Segment[] = [
    { text: `${PANELS.indexOf(panel) + 1} ${PANEL_NAMES[panel]}`, style: ink(frame, { fg: area, bold: focused }) },
    { text: `  ${total}`, style: ink(frame, { fg: "dim" }) },
  ]
  if (focused && (view.filter.text || view.filter.editing))
    title.push({ text: `  /${view.filter.text}${view.filter.editing ? "▌" : ""}`, style: ink(frame, { fg: "accent" }) })
  const score = session.result?.healthScore
  if (panel === "health" && score) {
    const role = score.score >= 80 ? "good" : score.score >= 60 ? "warn" : "bad"
    title.push({ text: `  ● ${score.score} ${score.grade}`, style: ink(frame, { fg: role }) })
  }
  const footer: Segment[] =
    focused && rows.length > 0 ? [{ text: `${cursor + 1} of ${rows.length}`, style: ink(frame, { fg: "dim" }) }] : []
  const inner = drawPanel(frame, r, { border: focused ? area : (palette.faint as `#${string}`), title, footer })
  if (inner.rows <= 0) return

  chips(frame, { ...inner, rows: 1 }, session, panel, gi, focused)
  const list = { x: inner.x, y: inner.y + 1, columns: inner.columns, rows: inner.rows - 1 }
  if (list.rows <= 0) return

  if (rows.length === 0) {
    const run = session.run.state
    const [msg, role]: [string, Role] =
      run === "running" && !session.result
        ? ["running fallow…", "dim"]
        : run === "failed" && !session.result
          ? ["fallow failed: see the status line", "bad"]
          : focused && view.filter.text
            ? ["no matches", "dim"]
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
    })
  }
}
