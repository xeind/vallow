// The whole screen: header, three area panels on the left, Detail on the
// right, the status line, and the help overlay over them. Reads the Session
// and the ViewState; changes neither.
import { center, type Frame, type Rect, split, text } from "tui"
import { openUserThreads } from "../../core/session.ts"
import type { Panel, Session } from "../../core/types.ts"
import { type HelpEntry, type Mode, modeOf } from "../commands.ts"
import type { Motion } from "../motion/motion.ts"
import { type Composer, PANELS, type Toast, type ViewState } from "../state.ts"
import { ink, paintGround } from "../theme/roles.ts"
import { drawHeader, drawHelp, drawStatus } from "./chrome.ts"
import { type ComposerBox, drawChooser, drawComposer, drawMenu } from "./chooser.ts"
import { rememberTracked } from "./delegation.ts"
import { drawEdits, fixLines, ignoreLines } from "./edits.ts"
import { type DetailContext, drawDetail } from "./detail.ts"
import { drawNotes } from "./notes.ts"
import { drawAreaPanel, selectedRowRect } from "./list.ts"
import { authorOf, goneSummary } from "./thread.ts"
import { cloneNames, show } from "./model.ts"

// a mode without its own word shows its name, so a new mode still says where keys go
const MODE_BADGE: Partial<Record<Mode, string>> = { normal: "", menu: "actions", help: "keys", palette: "commands" }
const badgeOf = (m: Mode): string => MODE_BADGE[m] ?? m

export const MIN_COLUMNS = 40
export const MIN_ROWS = 12

/** How long a toast shows, by tone: errors stay longer. */
export const TOAST_MS: Record<Toast["tone"], number> = { info: 4000, success: 4000, error: 8000 }

export function liveToast(toasts: readonly Toast[], now: number): Toast | undefined {
  const t = toasts.at(-1)
  return t && now - t.at < TOAST_MS[t.tone] ? t : undefined
}

export interface ViewContext {
  help: HelpEntry[]
  footer: HelpEntry[]
  /** Every animation; view() calls its begin() first. */
  motion: Motion
  /** Wall clock in ms. */
  now: number
  redraw: () => void
  /** Which scrollbars show: those of a list or preview that just moved. */
  scrolling?: { preview: boolean; panels: Partial<Record<Panel, boolean>> }
  /** The panels' width after the user dragged the divider; the bucket's default when undefined. */
  listColumns?: number
  /** The first-run hint's keys; they lead the footer while set. */
  hint?: HelpEntry[]
  /** The : palette's matches, best first, while it is open. */
  palette?: HelpEntry[]
  /** The a menu's commands, while it is open. */
  menu?: HelpEntry[]
  /** config.json's theme, when it sets one: the picker says a pick lasts only this run. */
  themePinned?: string
  /** The T picker's themes in order, with each one's kind, while it is open. */
  themes?: { name: string; kind?: string }[]
  /** The empty or error state to show in the Detail pane (ux's firstScreen). */
  first?: DetailContext["first"]
}

const gone = (s: Session, v: ViewState) => {
  const g = goneSummary(s, v)
  return g ? { gone: g } : {}
}

/** The hint's keys first, then the footer's, each command once. */
function withHint(hint: readonly HelpEntry[], footer: readonly HelpEntry[]): HelpEntry[] {
  const ids = new Set(hint.map((h) => h.id))
  return [...hint, ...footer.filter((f) => !ids.has(f.id))]
}

/** Width buckets: under 100 columns one panel sits over the detail; from 160 a notes column joins. */
export type Bucket = "narrow" | "medium" | "wide"
export const NARROW_BELOW = 100
export const WIDE_FROM = 160
const NOTES_W = 40

export function bucketOf(columns: number): Bucket {
  return columns < NARROW_BELOW ? "narrow" : columns >= WIDE_FROM ? "wide" : "medium"
}

/** Columns for the area panels: half up to 120 columns, then 40% and at least 60. */
export function listWidth(columns: number): number {
  return columns <= 120 ? Math.floor(columns / 2) : Math.max(60, Math.floor(columns * 0.4))
}

export interface Layout {
  bucket: Bucket
  header: Rect
  /** In the narrow bucket all three share one rect, and only the focused panel draws. */
  panels: Record<Panel, Rect>
  detail: Rect
  /** The wide bucket's notes column. */
  notes?: Rect
  status: Rect
  /** The column between the panels and the detail that a drag moves; undefined when stacked. */
  divider?: number
}

/**
 * Where everything goes. `listColumns` is the panels' width after a drag
 * of the divider; it is kept between 30 columns and the detail's 40.
 */
export function layout(screen: Rect, listColumns?: number): Layout | undefined {
  if (screen.columns < MIN_COLUMNS || screen.rows < MIN_ROWS) return undefined
  const [header, body, status] = split(screen, "rows", [1, -1, 1])
  if (!header || !body || !status) return undefined
  const bucket = bucketOf(screen.columns)

  if (bucket === "narrow") {
    // the focused panel over the detail; the panel keeps at least 3 list rows
    const top = Math.max(6, Math.floor(body.rows * 0.42))
    const [list, detail] = split(body, "rows", [top, -1])
    if (!list || !detail) return undefined
    return { bucket, header, panels: { "dead-code": list, dupes: list, health: list }, detail, status }
  }

  let main = body
  let notes: Rect | undefined
  if (bucket === "wide") {
    const [m, n] = split(body, "columns", [-1, NOTES_W])
    if (m && n) [main, notes] = [m, n]
  }
  const want = listColumns ?? listWidth(screen.columns)
  const lw = Math.max(30, Math.min(want, main.columns - 40))
  const [left, detail] = split(main, "columns", [lw, -1])
  if (!left || !detail) return undefined
  // equal thirds whatever has the focus: panels never resize on a switch
  const third = Math.floor(left.rows / 3)
  const rem = left.rows % 3
  const panels = {} as Record<Panel, Rect>
  let y = left.y
  PANELS.forEach((p, i) => {
    const h = third + (i < rem ? 1 : 0)
    panels[p] = { x: left.x, y, columns: left.columns, rows: h }
    y += h
  })
  return { bucket, header, panels, detail, status, divider: left.x + left.columns, ...(notes ? { notes } : {}) }
}

/** Rows a panel's list shows: its box, less the borders and the chip line. */
export function listRows(screen: Rect, panel: Panel, listColumns?: number): number {
  const l = layout(screen, listColumns)
  return l ? Math.max(1, l.panels[panel].rows - 3) : 1
}

export function view(frame: Frame, session: Session, v: ViewState, c: ViewContext): void {
  c.motion.begin(frame, session, v)
  paintGround(frame)
  const l = layout(frame.rect, c.listColumns)
  if (!l) {
    const msg = `terminal too small: need ${MIN_COLUMNS}×${MIN_ROWS}`
    const r = center(frame.rect, Math.min(frame.rect.columns, msg.length), 1)
    text(frame, r.x, r.y, msg, ink(frame, { fg: "dim" }), frame.rect)
    return
  }
  drawHeader(frame, l.header, { session, motion: c.motion, now: c.now, watching: v.watching, introducedOnly: v.introducedOnly })
  const flash = c.motion.flash.at(frame)
  rememberTracked(session)
  const stacked = l.bucket === "narrow"
  // stacked thread mode: the thread needs every row, and its keys do not act on the list (review-6 G1)
  const threadOnly = stacked && v.thread !== undefined
  const detail = threadOnly ? { ...l.detail, y: l.header.y + 1, rows: l.status.y - l.header.y - 1 } : l.detail
  for (const p of PANELS) {
    if (stacked && (p !== v.panel || threadOnly)) continue
    drawAreaPanel(frame, l.panels[p], p, { session, view: v, flash, now: c.now, tabs: stacked, scrolling: c.scrolling?.panels[p] ?? false, motion: c.motion })
  }
  drawDetail(frame, detail, {
    session,
    view: v,
    redraw: c.redraw,
    now: c.now,
    scrolling: c.scrolling?.preview ?? false,
    thread: !l.notes,
    threadFirst: threadOnly,
    ...(c.first ? { first: c.first } : {}),
  })
  if (l.notes) drawNotes(frame, l.notes, { session, view: v, now: c.now })
  const mode = modeOf(v)
  const hints = c.hint && mode === "normal" ? withHint(c.hint, c.footer) : c.footer
  drawStatus(frame, l.status, { session, hints, toast: liveToast(v.toasts, c.now), open: openUserThreads(session).length, ...gone(session, v), mode: v.keyPrefix ? `${v.keyPrefix}…` : badgeOf(mode) })
  const enter = c.motion.overlay.at(frame)
  if (v.overlay === "help") drawHelp(frame, c.help, v.helpScroll, enter)
  if (v.overlay === "menu") {
    const row = selectedRowRect(l.panels[v.panel], session, v, v.panel)
    if (row) drawMenu(frame, row, c.menu ?? [], enter)
  }
  if (v.overlay === "palette")
    drawChooser(frame, {
      title: "Commands",
      query: v.palette.query,
      rows: (c.palette ?? []).map((e) => ({ label: e.label, note: e.keys.join(" ") })),
      index: v.palette.index,
      empty: "no command matches",
      fixed: true,
    }, enter)
  if (v.overlay === "themes")
    drawChooser(frame, {
      title: c.themePinned ? `Theme · config.json sets ${c.themePinned}` : "Theme",
      rows: (c.themes ?? []).map((t) => ({ label: t.name, marked: t.name === v.themePicker.opened, ...(t.kind ? { note: t.kind } : {}) })),
      index: v.themePicker.index,
      empty: "no themes",
    }, enter)
  if (v.overlay === "ignore") drawEdits(frame, "Ignore in the fallow config", ignoreLines(v.ignorePicker), enter)
  if (v.overlay === "fix") drawEdits(frame, "Fix with fallow", fixLines(v.fix), enter)
  if (v.overlay === "composer" && v.composer) drawComposer(frame, detail, composerBox(session, v.composer), enter)
  if (v.overlay === "agents") {
    const open = openUserThreads(session).length
    drawChooser(frame, {
      title: open > 0 ? `Send ${open} open comment${open === 1 ? "" : "s"} to` : "Send comments to",
      rows: v.agentPicker.entries.map((e) => ({ label: e.label, note: e.detail })),
      index: v.agentPicker.index,
      empty: v.agentPicker.loading ? "looking for agent panes…" : "no agent panes in this session",
    }, enter)
  }
}

/** The composer's title: what the comment is on, or whose note it answers. */
function composerBox(session: Session, c: Composer): ComposerBox {
  const to = c.replyTo ? session.notes.find((n) => n.id === c.replyTo) : undefined
  if (to) {
    // the box may cover the note it answers: its first words stay in view
    const quote = to.body.split("\n")[0] ?? ""
    return { title: `Reply to ${authorOf(to)} · “${quote}”`, text: c.text }
  }
  const f = session.result?.findings.find((x) => x.id === c.findingId)
  const name = f ? show({ finding: f, at: f.at, depth: 0 }, cloneNames(session)).title : "this finding"
  return { title: `Comment on ${name}`, text: c.text }
}
