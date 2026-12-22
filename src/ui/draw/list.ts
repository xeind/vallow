// One area panel: the group chips, then the rows of the selected group.
import { type Frame, type Rect, text, truncate, widthOf } from "tui"
import { openUserThreads, threadRoot } from "../../core/session.ts"
import { isDegraded, type Mark, type Panel, type Session } from "../../core/types.ts"
import { type Group, groupsOf, PANELS, rowsOf, selectedIndex, type ViewState } from "../state.ts"
import { areaColor, identity, ink, markColor, mix, onColor, palette, severityColor, type Role } from "../theme/roles.ts"
import { chipTitle, cloneNames, count as num, groupSummary, type Shown, show } from "./model.ts"
import type { Motion } from "../motion/motion.ts"
import { waveCells } from "../motion/wave.ts"
import { ghostsOf, type RowWork, workOf } from "./delegation.ts"
import { drawPanel, drawScrollbar, type Segment } from "./panel.ts"

export const PANEL_NAMES: Record<Panel, string> = { "dead-code": "Dead Code", dupes: "Dupes", health: "Health" }

/** The first row drawn: ux's offset, moved only as far as needed to keep the cursor on screen. */
export function firstVisible(offset: number, cursor: number, rows: number, length: number): number {
  const keep = Math.min(Math.max(offset, cursor - rows + 1), cursor)
  return Math.max(0, Math.min(keep, length - rows))
}

/**
 * The panel's groups holding only what its lists show: in a branch review
 * with introducedOnly, what the branch added. Each group stays, possibly
 * empty, so its chip keeps its place and its index.
 */
export function shownGroups(session: Session, view: ViewState, panel: Panel): Group[] {
  const groups = groupsOf(session, panel)
  const audit = session.result?.audit
  if (!view.introducedOnly || !audit) return groups
  const added = new Set(audit.introduced)
  return groups.map((g) => ({ ...g, findings: g.findings.filter((f) => added.has(f.id)) }))
}

function chips(frame: Frame, r: Rect, session: Session, view: ViewState, panel: Panel, active: number, focused: boolean): void {
  const groups = shownGroups(session, view, panel)
  if (groups.length === 0) return
  const on = focused ? ("selection" as const) : ("surface" as const)
  // a branch review lists only what the branch introduced: a group with none of it says nothing (review-6 P26)
  const reviewing = view.introducedOnly && session.result?.audit !== undefined
  const parts = groups.map((g, i): Segment[] => {
    const { count, worst } = groupSummary(g)
    const sev = severityColor(worst)
    if (reviewing && count === 0 && i !== active) return []
    if (i === active)
      return [
        { text: ` ${chipTitle(g)} `, style: ink(frame, { fg: focused ? "onSelection" : "text", bg: on, bold: true }) },
        { text: num(count), style: ink(frame, { fg: worst ? sev : focused ? "onSelection" : "text", bg: on, bold: true }) },
        { text: " ", style: ink(frame, { bg: on }) },
        { text: " ", style: ink(frame, {}) },
      ]
    return [
      { text: `${chipTitle(g)} `, style: ink(frame, { fg: "dim" }) },
      { text: num(count), style: ink(frame, { fg: sev }) },
      { text: "  ", style: ink(frame, {}) },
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
    // a chip that is not the last keeps two columns free, for the "…" and a space before the border
    const end = i === parts.length - 1 ? r.x + r.columns : r.x + r.columns - 2
    if (x + w(p) > end) {
      text(frame, x, r.y, "…", ink(frame, { fg: "dim" }), r)
      break
    }
    for (const s of p) x = text(frame, x, r.y, s.text, s.style, r)
  }
}

/**
 * A path cut from the left, so the file name stays: "…/sections/ProjectGrid.tsx",
 * then "…ProjectGrid.tsx". A name too long even alone loses the middle of its
 * stem and keeps its extension: "Project….tsx".
 */
export function truncatePath(path: string, columns: number): string {
  if (widthOf(path) <= columns) return path
  const parts = path.split("/")
  for (let i = 1; i < parts.length; i++) {
    const tail = `…/${parts.slice(i).join("/")}`
    if (widthOf(tail) <= columns) return tail
  }
  const name = parts.at(-1) ?? path
  if (widthOf(name) + 1 <= columns) return `…${name}`
  const dot = name.lastIndexOf(".")
  const ext = dot > 0 ? name.slice(dot) : ""
  if (ext && widthOf(ext) + 2 <= columns) return truncate(name.slice(0, dot), columns - widthOf(ext)) + ext
  return truncate(name, columns)
}

/** Paths keep their file name; other text, scoped package names (@scope/name) included, is cut at the end. */
export const fit = (s: string, columns: number): string =>
  s.includes("/") && !s.includes(" ") && !s.startsWith("@") ? truncatePath(s, columns) : truncate(s, columns)

function scoreRole(score: number | undefined, max: number): Role {
  if (score === undefined || max === 0) return "dim"
  return score >= (max * 2) / 3 ? "bad" : score >= max / 3 ? "warn" : "dim"
}

export interface NoteCounts {
  open: number
  agent: number
}

/** Per finding: the user's open threads, and the agent's notes when they show. A resolved thread counts nowhere. */
export function noteCounts(session: Session, view: ViewState): Map<string, NoteCounts> {
  const out = new Map<string, NoteCounts>()
  const at = (id: string) => out.get(id) ?? { open: 0, agent: 0 }
  for (const n of openUserThreads(session)) out.set(n.findingId, { ...at(n.findingId), open: at(n.findingId).open + 1 })
  const resolved = new Set(session.notes.filter((n) => n.resolvedAt !== undefined).map((n) => n.id))
  for (const n of session.notes) {
    if (n.author !== "agent" || !view.agentNotesShown) continue
    if (resolved.has(threadRoot(session.notes, n.id)?.id ?? n.id)) continue
    out.set(n.findingId, { ...at(n.findingId), agent: at(n.findingId).agent + 1 })
  }
  return out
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
  /** The user's open comment threads on the finding (✎N), and the agent's notes and replies (◆N). */
  notes: NoteCounts
  /** How bright the jump highlight is on this row, 0 to 1. */
  flash: number
  /** In a branch review, whether the branch added the finding; undefined outside one. */
  introduced: boolean | undefined
  /** An agent working on the finding, or one that tried and left it. */
  work: RowWork | undefined
  /** A new row's accent tint, 1 as it comes in, 0 at rest. */
  arrive: number
  /** The time the working wave draws at, in seconds; set only while an agent works on the row. */
  wave?: number
  /** How much brighter the ◆N badge is: a new agent note. */
  pulse: number
  /** How much brighter the ✗ badge is as it lands. */
  land: number
}

function rowBackground(l: RowLook): `#${string}` | undefined {
  let bg: `#${string}` | undefined = l.selected
    ? ((l.focused ? palette.selection : palette.surface) as `#${string}`)
    : l.mark
      ? mix(palette.surface, markColor(l.mark.tone), 0.22)
      : undefined
  if (l.flash > 0.01) bg = mix(bg ?? palette.surface, palette.accent, 0.55 * l.flash)
  if (l.arrive > 0.01) bg = mix(bg ?? palette.surface, palette.accent, 0.35 * l.arrive)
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
  if (l.mark?.label) badges.push({ text: ` ${l.mark.label} `, style: ink(frame, { fg: onColor(markColor(l.mark.tone)), bg: markColor(l.mark.tone), bold: true }) })
  if (l.work?.state === "working") {
    // a small wave beside the agent's name while it works
    const wave = waveCells(l.wave ?? 0, 3).map((w) => w.glyph).join("")
    badges.push({ text: `${wave} ${l.work.agent}`, style: on("accent", true) })
  } else if (l.work?.state === "remaining") {
    const fg = l.land > 0.01 ? mix(palette.bad, palette.text, 0.6 * l.land) : ("bad" as const)
    badges.push({ text: `✗ ${l.work.agent}`, style: on(fg, true) })
  }
  if (l.notes.open > 0) badges.push({ text: `✎${l.notes.open}`, style: on("warn", true) })
  if (l.notes.agent > 0) {
    // a new agent reply brightens the badge for a moment (motion's pulse)
    const style =
      l.pulse > 0.01 ? ink(frame, { fg: "accent", bg: mix(bg ?? palette.surface, palette.accent, 0.45 * l.pulse), bold: true }) : on("accent", true)
    badges.push({ text: `◆${l.notes.agent}`, style })
  }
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
  motion: Motion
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
export function panelTabs(session: Session, view: ViewState, columns: number): Tab[] {
  const count = (p: Panel) => num(shownGroups(session, view, p).reduce((n, g) => n + g.findings.length, 0))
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

/** Where the panel in `r` draws its selected row; undefined when it has none. Mirrors drawAreaPanel at rest. */
export function selectedRowRect(r: Rect, session: Session, view: ViewState, panel: Panel): Rect | undefined {
  const rows = rowsOf(session, view, panel).length
  const list = { x: r.x + 1, y: r.y + 2, columns: r.columns - 2, rows: r.rows - 3 }
  if (rows === 0 || list.rows <= 0) return undefined
  const cursor = selectedIndex(session, view, panel)
  const start = firstVisible(view.panels[panel].offset, cursor, list.rows, rows)
  return { x: list.x, y: list.y + cursor - start, columns: list.columns, rows: 1 }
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
  const total = shownGroups(session, view, panel).reduce((n, g) => n + g.findings.length, 0)

  const title: Segment[] = c.tabs
    ? tabSegments(frame, panelTabs(session, view, r.columns - 6), panel)
    : [
        { text: `${PANELS.indexOf(panel) + 1} ${PANEL_NAMES[panel]}`, style: ink(frame, { fg: area, bold: focused }) },
        { text: `  ${num(total)}`, style: ink(frame, { fg: "dim" }) },
      ]
  if (focused && (view.filter.text || view.filter.editing))
    title.push({ text: `  /${view.filter.text}${view.filter.editing ? "▌" : ""}`, style: ink(frame, { fg: "accent" }) })
  const score = session.result?.healthScore
  if (panel === "health" && score) {
    // the score counts to its new value after a re-run, green going up and red going down
    const g = c.motion.gauge.at(frame)
    const shown = g ? Math.round(g.shown) : score.score
    const role = g && g.direction !== 0 ? (g.direction > 0 ? "good" : "bad") : score.score >= 80 ? "good" : score.score >= 60 ? "warn" : "bad"
    title.push({ text: `  ● ${shown} ${score.grade}`, style: ink(frame, { fg: role }) })
  }
  const footer: Segment[] =
    focused && rows.length > 0 ? [{ text: `${num(cursor + 1)} of ${num(rows.length)}`, style: ink(frame, { fg: "dim" }) }] : []
  const border = mix(palette.faint, area, c.motion.focus.level(frame, panel))
  const inner = drawPanel(frame, r, { border, title, footer })
  if (inner.rows <= 0) return

  chips(frame, { ...inner, rows: 1 }, session, view, panel, gi, focused)
  const list = { x: inner.x, y: inner.y + 1, columns: inner.columns, rows: inner.rows - 1 }
  if (list.rows <= 0) return

  if (rows.length === 0) {
    // the last finding gone: confetti over the empty list, under any overlay
    for (const p of c.motion.confetti.at(frame, panel, list)) {
      const hue = identity[(p.x + p.y) % identity.length] ?? palette.accent
      text(frame, p.x, p.y, p.glyph, ink(frame, { fg: mix(palette.faint, hue, p.level) }), list)
    }
    if (drawGhosts(frame, list, list.y, session, panel, c, 1)) return
    const run = session.run.state
    const [msg, role]: [string, Role] =
      run === "running" && !session.result
        ? ["running fallow…", "dim"]
        : run === "failed" && !session.result
          ? ["✗ fallow failed: the cause and the fix are in Detail", "bad"]
          : focused && view.filter.text
            ? ["no matches", "dim"]
            : view.introducedOnly && session.result?.audit && groups.length > 0
              ? ["✓ nothing introduced here · i shows inherited", "good"]
            : !session.result
              ? ["", "dim"]
              : isDegraded(session.result)
                ? ["no findings · analysis incomplete", "warn"]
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
  const notes = noteCounts(session, view)
  const audit = session.result?.audit
  const introduced = audit ? new Set(audit.introduced) : undefined
  const work = workOf(session)
  const start = firstVisible(view.panels[panel].offset, cursor, list.rows, rows.length)
  // findings fixed by the last run leave at their old index, pushing the rows under them down:
  // in that merged list, row i sits one place lower for each leaving row at or above it
  const gone = [...c.motion.rows.leaving(frame, panel)].sort((a, b) => a.index - b.index)
  const posOf = (i: number) => gone.reduce((p, l) => (l.index <= p ? p + 1 : p), i)
  const top = posOf(start)
  const leaving = gone.filter((l) => l.index >= top && l.index < top + list.rows)
  for (const l of leaving) {
    const y = list.y + l.index - top
    const fg = mix(palette.faint, palette.dim, l.level)
    const title = show({ finding: l.finding, at: l.finding.at, depth: 0 }, names).title
    text(frame, list.x + 1 + numW + 3, y, fit(title, Math.max(1, list.columns - numW - 5)), ink(frame, { fg, strikethrough: true }), list)
  }
  for (let i = start; i < Math.min(rows.length, start + list.rows); i++) {
    const row = rows[i]
    const s = shown[i]
    if (!row || !s) continue
    const y = list.y + posOf(i) - top
    if (y >= list.y + list.rows) break
    const w = row.depth === 0 ? work.get(row.finding.id) : undefined
    drawRow(frame, list.x, y, list.columns, s, row.depth, {
      ord: (ords[i] ?? "").padStart(numW),
      noteW,
      maxScore,
      selected: i === cursor,
      focused,
      area,
      open: view.expanded.includes(row.finding.id),
      mark: row.depth === 0 ? marks.get(row.finding.id) : undefined,
      notes: (row.depth === 0 && notes.get(row.finding.id)) || { open: 0, agent: 0 },
      flash: row.depth === 0 && c.flash.findingId === row.finding.id ? c.flash.level : 0,
      introduced: introduced?.has(row.finding.id),
      work: w,
      arrive: row.depth === 0 ? c.motion.rows.arriving(frame, row.finding.id) : 0,
      ...(w?.state === "working" ? { wave: c.motion.loop(frame) } : {}),
      pulse: row.depth === 0 ? c.motion.pulse.level(frame, row.finding.id) : 0,
      land: w?.state === "remaining" ? c.motion.handOff.level(frame, c.now - w.at, "remaining") : 0,
    })
  }

  if (c.scrolling) drawScrollbar(frame, r.x + r.columns - 1, list.y, list.rows, rows.length, start + 1, Math.min(list.rows, rows.length), area)
  drawGhosts(frame, list, list.y + Math.min(rows.length - start + leaving.length, list.rows), session, panel, c, numW)
}

/** Fixed by an agent: ghost rows under the list settle to ✓ and fade out. True when any was drawn. */
function drawGhosts(frame: Frame, list: Rect, top: number, session: Session, panel: Panel, c: ListContext, numW: number): boolean {
  const ghosts = ghostsOf(session, panel, c.now)
    .map((g) => ({ ...g, level: c.motion.handOff.level(frame, g.ageMs, "fixed") }))
    .filter((g) => g.level > 0)
  const names = cloneNames(session)
  let gy = top
  for (const g of ghosts) {
    if (gy >= list.y + list.rows) break
    const fg = mix(palette.faint, palette.good, g.level)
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
  return ghosts.length > 0
}

function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`
}
