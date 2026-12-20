// What sits under a cell of the screen, worked out from the same layout the
// view draws with, so a click lands where the user sees it.
import { type Rect, widthOf } from "tui"
import type { Panel, Session } from "../../core/types.ts"
import { PANELS, rowsOf, selectedIndex, type ViewState } from "../state.ts"
import { firstVisible, panelTabs, TABS_INDENT } from "./list.ts"
import { layout } from "./view.ts"

export type Hit =
  | { kind: "row"; panel: Panel; index: number }
  | { kind: "tab"; panel: Panel }
  | { kind: "panel"; panel: Panel }
  | { kind: "preview" }
  | { kind: "divider" }
  | { kind: "none" }

const inside = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.columns && y >= r.y && y < r.y + r.rows

export function hitAt(screen: Rect, s: Session, v: ViewState, x: number, y: number, listColumns?: number): Hit {
  const l = layout(screen, listColumns)
  if (!l) return { kind: "none" }
  // the divider is the panels' right border and the detail's left one
  if (l.divider !== undefined && (x === l.divider - 1 || x === l.divider) && y > l.header.y && y < l.status.y) return { kind: "divider" }
  const shown = l.bucket === "narrow" ? [v.panel] : PANELS
  for (const p of shown) {
    const r = l.panels[p]
    if (!inside(r, x, y)) continue
    if (l.bucket === "narrow" && y === r.y) {
      let at = r.x + TABS_INDENT
      for (const t of panelTabs(s, v, r.columns - 6)) {
        at += t.gap
        const end = at + widthOf(t.name) + widthOf(t.count)
        if (x >= at && x < end) return { kind: "tab", panel: t.panel }
        at = end
      }
      return { kind: "panel", panel: p }
    }
    // rows start under the top border and the chip line
    const top = r.y + 2
    const visible = r.rows - 3
    const rows = rowsOf(s, v, p)
    if (y < top || y >= top + visible || x === r.x || x === r.x + r.columns - 1) return { kind: "panel", panel: p }
    const start = firstVisible(v.panels[p].offset, selectedIndex(s, v, p), visible, rows.length)
    const index = start + (y - top)
    return index < rows.length ? { kind: "row", panel: p, index } : { kind: "panel", panel: p }
  }
  if (inside(l.detail, x, y)) return { kind: "preview" }
  return { kind: "none" }
}
