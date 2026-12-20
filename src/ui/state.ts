// What the TUI shows on top of the Session: focus, selection, scroll,
// filter, overlays and toasts. Commands change it through setView; views
// read it with the Session and never change either. Rows and groups are
// derived here so that drawing and key handling agree on what is selected.
import type { Finding, Location, Panel, Session } from "../core/types.ts"

export const PANELS: readonly Panel[] = ["dead-code", "dupes", "health"]

export interface PanelView {
  /** Index of the selected group in groupsOf(). */
  group: number
  /** Index of the selected row in rowsOf(); read through selectedIndex(), which clamps. */
  cursor: number
  /** First row drawn in the list. */
  offset: number
}

/** help: the key overlay. menu: the action menu for the selected finding. */
export type Overlay = "help" | "menu"

export interface Toast {
  id: number
  text: string
  tone: "info" | "success" | "error"
  /** Date.now() when it was raised. */
  at: number
}

/** A suppression comment Vallow inserted, kept so u can take it out again. */
export interface SuppressEdit {
  /** Absolute path. */
  path: string
  /** 1-based line the comment now sits on. */
  line: number
  /** The whole inserted line, indent included. */
  text: string
}

export interface ViewState {
  panel: Panel
  panels: Record<Panel, PanelView>
  /** Ids of clone findings whose locations are shown. */
  expanded: readonly string[]
  /** Lines the code preview is scrolled from the selected line. */
  previewScroll: number
  /** Filter for the focused panel; editing means keys type into it. */
  filter: { text: string; editing: boolean }
  overlay?: Overlay
  /** Newest last. */
  toasts: readonly Toast[]
  /** Suppressions this session inserted, newest last. */
  suppressed: readonly SuppressEdit[]
  /** Re-run when a file under the root changes. */
  watching: boolean
}

export function initialView(): ViewState {
  const panel = (): PanelView => ({ group: 0, cursor: 0, offset: 0 })
  return {
    panel: "dead-code",
    panels: { "dead-code": panel(), dupes: panel(), health: panel() },
    expanded: [],
    previewScroll: 0,
    filter: { text: "", editing: false },
    toasts: [],
    suppressed: [],
    watching: false,
  }
}

export interface Group {
  id: string
  title: string
  findings: Finding[]
}

/** One list line: a finding, or (depth 1) one location of an expanded clone. */
export interface Row {
  finding: Finding
  at: Location
  depth: 0 | 1
}

const HEALTH_GROUPS = [
  { id: "complexity", title: "Complex Functions" },
  { id: "hotspot", title: "Hotspots" },
  { id: "target", title: "Refactor Targets" },
  { id: "flag", title: "Stale Flags" },
] as const

/** A panel's groups in Go v1's order: dead code by rule, clones biggest first, health by type. */
export function groupsOf(s: Session, panel: Panel): Group[] {
  const findings = s.result?.findings ?? []
  switch (panel) {
    case "dead-code": {
      const groups: Group[] = []
      for (const f of findings) {
        if (f.type !== "dead-code") continue
        let g = groups.find((x) => x.id === f.rule)
        if (!g) groups.push((g = { id: f.rule, title: f.rule, findings: [] }))
        g.findings.push(f)
      }
      return groups
    }
    case "dupes": {
      const clones = findings.filter((f) => f.type === "clone").sort((a, b) => b.lines - a.lines)
      return clones.length ? [{ id: "clones", title: "Clones", findings: clones }] : []
    }
    case "health":
      return HEALTH_GROUPS.map((h) => ({ ...h, findings: findings.filter((f) => f.type === h.id) })).filter(
        (g) => g.findings.length > 0,
      )
  }
}

function searchText(f: Finding): string {
  const parts = [f.rule, f.at.path]
  if (f.type === "dead-code" || f.type === "complexity") parts.push(f.symbol ?? "")
  if (f.type === "clone") parts.push(f.suggestedName ?? "", ...f.instances.map((i) => i.path))
  if (f.type === "target") parts.push(f.recommendation)
  if (f.type === "flag") parts.push(f.name, ...f.reasons)
  return parts.join(" ").toLowerCase()
}

/**
 * The rows of a panel's selected group, as the list shows them. The filter
 * applies to the focused panel only. A clone that matches the filter shows
 * all its locations: a filter never hides its own hits.
 */
export function rowsOf(s: Session, v: ViewState, panel: Panel = v.panel): Row[] {
  const groups = groupsOf(s, panel)
  const group = groups[Math.min(v.panels[panel].group, groups.length - 1)]
  if (!group) return []
  const query = panel === v.panel ? v.filter.text.toLowerCase() : ""
  const rows: Row[] = []
  for (const f of group.findings) {
    if (query && !searchText(f).includes(query)) continue
    rows.push({ finding: f, at: f.at, depth: 0 })
    if (f.type === "clone" && (query || v.expanded.includes(f.id))) {
      for (const at of f.instances) rows.push({ finding: f, at, depth: 1 })
    }
  }
  return rows
}

/** The cursor clamped to the rows that exist now: a re-run may have removed some. */
export function selectedIndex(s: Session, v: ViewState, panel: Panel = v.panel): number {
  const n = rowsOf(s, v, panel).length
  return Math.max(0, Math.min(v.panels[panel].cursor, n - 1))
}

export function selectedRow(s: Session, v: ViewState): Row | undefined {
  return rowsOf(s, v)[selectedIndex(s, v)]
}
