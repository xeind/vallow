// The whole screen: header, three area panels on the left, Detail on the
// right, the status line, and the help overlay over them. Reads the Session
// and the ViewState; changes neither.
import { center, type Frame, type Rect, split, text } from "tui"
import type { Panel, Session } from "../../core/types.ts"
import { type HelpEntry, type Mode, modeOf } from "../commands.ts"
import type { FixedMotion } from "../motion/fixed.ts"
import type { Flash } from "../motion/flash.ts"
import { PANELS, type Toast, type ViewState } from "../state.ts"
import { ink } from "../theme/roles.ts"
import { drawHeader, drawHelp, drawStatus } from "./chrome.ts"
import { rememberDelegated } from "./delegation.ts"
import { drawDetail } from "./detail.ts"
import { drawAreaPanel } from "./list.ts"

const MODE_BADGE: Record<Mode, string> = { normal: "", filter: "filter", menu: "actions", help: "keys" }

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
  fixed: FixedMotion
  /** The highlight on a row the selection jumped to. */
  flash: Flash
  /** Wall clock in ms. */
  now: number
  redraw: () => void
}

/** Columns for the area panels: half up to 120 columns, then 40% and at least 60. */
export function listWidth(columns: number): number {
  return columns <= 120 ? Math.floor(columns / 2) : Math.max(60, Math.floor(columns * 0.4))
}

interface Layout {
  header: Rect
  panels: Record<Panel, Rect>
  detail: Rect
  status: Rect
}

export function layout(screen: Rect): Layout | undefined {
  if (screen.columns < MIN_COLUMNS || screen.rows < MIN_ROWS) return undefined
  const [header, body, status] = split(screen, "rows", [1, -1, 1])
  if (!header || !body || !status) return undefined
  const [left, detail] = split(body, "columns", [listWidth(screen.columns), -1])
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
  return { header, panels, detail, status }
}

/** Rows a panel's list shows: its box, less the borders and the chip line. */
export function listRows(screen: Rect, panel: Panel): number {
  const l = layout(screen)
  return l ? Math.max(1, l.panels[panel].rows - 3) : 1
}

export function view(frame: Frame, session: Session, v: ViewState, c: ViewContext): void {
  const l = layout(frame.rect)
  if (!l) {
    const msg = `terminal too small: need ${MIN_COLUMNS}×${MIN_ROWS}`
    const r = center(frame.rect, Math.min(frame.rect.columns, msg.length), 1)
    text(frame, r.x, r.y, msg, ink(frame, { fg: "dim" }), frame.rect)
    return
  }
  drawHeader(frame, l.header, { session, fixed: c.fixed, now: c.now, watching: v.watching })
  const flash = c.flash.at(frame)
  rememberDelegated(session)
  for (const p of PANELS) drawAreaPanel(frame, l.panels[p], p, { session, view: v, flash, now: c.now })
  drawDetail(frame, l.detail, { session, view: v, redraw: c.redraw, now: c.now })
  drawStatus(frame, l.status, { session, hints: c.footer, toast: liveToast(v.toasts, c.now), mode: v.keyPrefix ? `${v.keyPrefix}…` : MODE_BADGE[modeOf(v)] })
  if (v.overlay === "help") drawHelp(frame, c.help)
}
