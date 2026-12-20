// The wide layout's notes column: every note in the session, newest first,
// under the finding it belongs to. The selected finding's notes are marked.
import { type Frame, type Rect, text, wrap } from "tui"
import type { Session } from "../../core/types.ts"
import { selectedRow, type ViewState } from "../state.ts"
import { ink, palette } from "../theme/roles.ts"
import { ago } from "./detail.ts"
import { fit } from "./list.ts"
import { cloneNames, show } from "./model.ts"
import { drawPanel } from "./panel.ts"

export interface NotesContext {
  session: Session
  view: ViewState
  now: number
}

export function drawNotes(frame: Frame, r: Rect, c: NotesContext): void {
  const notes = c.session.notes.filter((n) => n.author === "user" || c.view.agentNotesShown).slice().reverse()
  const inner = drawPanel(frame, r, {
    border: palette.faint as `#${string}`,
    title: [
      { text: "Notes", style: ink(frame, { fg: "text", bold: true }) },
      { text: `  ${notes.length}`, style: ink(frame, { fg: "dim" }) },
    ],
  })
  const box = { x: inner.x + 1, y: inner.y, columns: inner.columns - 2, rows: inner.rows }
  const end = box.y + box.rows
  if (box.rows <= 0 || box.columns <= 4) return
  if (notes.length === 0) {
    const lines = wrap("No notes yet. An agent adds them with `vallow session note add`; ]n jumps between them.", box.columns)
    lines.forEach((l, i) => text(frame, box.x, box.y + i, l, ink(frame, { fg: "dim" }), box))
    return
  }
  const findings = new Map((c.session.result?.findings ?? []).map((f) => [f.id, f]))
  const names = cloneNames(c.session)
  const selected = selectedRow(c.session, c.view)?.finding.id
  let y = box.y
  for (const n of notes) {
    if (y + 2 >= end) break
    const f = findings.get(n.findingId)
    const here = n.findingId === selected
    const name = f ? show({ finding: f, at: f.at, depth: 0 }, names).title : `${n.findingId} (gone)`
    text(frame, box.x, y, here ? "▌" : " ", ink(frame, { fg: "accent" }), box)
    text(frame, box.x + 1, y++, fit(name, box.columns - 1), ink(frame, { fg: f ? "accent" : "dim", bold: here }), box)
    const agent = n.author === "agent"
    const x = text(frame, box.x + 1, y, agent ? "◆ agent" : "✎ you", ink(frame, { fg: agent ? "accent" : "warn" }), box)
    text(frame, x, y++, `  ${ago(n.createdAt, c.now)}`, ink(frame, { fg: "dim" }), box)
    for (const line of wrap(n.body, box.columns - 3)) {
      if (y >= end) break
      text(frame, box.x + 1, y, "│ ", ink(frame, { fg: agent ? "accent" : "warn" }), box)
      text(frame, box.x + 3, y++, line, ink(frame, { fg: "text" }), box)
    }
    y++
  }
}
