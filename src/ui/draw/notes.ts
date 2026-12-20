// The wide layout's notes column: every finding with comments, the newest
// activity first, each with its threads. The selected finding is marked.
import { type Frame, type Rect, text, wrap } from "tui"
import type { Session } from "../../core/types.ts"
import { selectedRow, type ViewState } from "../state.ts"
import { ink, palette } from "../theme/roles.ts"
import { fit } from "./list.ts"
import { cloneNames, show } from "./model.ts"
import { loopOf, threadNotes } from "./loop_stub.ts"
import { drawPanel } from "./panel.ts"
import { drawThread } from "./thread.ts"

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
      { text: "Comments", style: ink(frame, { fg: "text", bold: true }) },
      { text: `  ${notes.length}`, style: ink(frame, { fg: "dim" }) },
    ],
  })
  const box = { x: inner.x + 1, y: inner.y, columns: inner.columns - 2, rows: inner.rows }
  const end = box.y + box.rows
  if (box.rows <= 0 || box.columns <= 4) return
  if (notes.length === 0) {
    const lines = wrap("No comments yet. m comments on the selected finding; an agent answers in the thread. ]n jumps between them.", box.columns)
    lines.forEach((l, i) => text(frame, box.x, box.y + i, l, ink(frame, { fg: "dim" }), box))
    return
  }
  const findings = new Map((c.session.result?.findings ?? []).map((f) => [f.id, f]))
  const names = cloneNames(c.session)
  const selected = selectedRow(c.session, c.view)?.finding.id
  // findings with the newest activity first, each with its threads
  const order: string[] = []
  for (const n of notes) if (!order.includes(n.findingId)) order.push(n.findingId)
  let y = box.y
  for (const id of order) {
    if (y + 2 >= end) break
    const f = findings.get(id)
    const here = id === selected
    const name = f ? show({ finding: f, at: f.at, depth: 0 }, names).title : `${id} (gone)`
    text(frame, box.x, y, here ? "▌" : " ", ink(frame, { fg: "accent" }), box)
    text(frame, box.x + 1, y++, fit(name, box.columns - 1), ink(frame, { fg: f ? "accent" : "dim", bold: here }), box)
    const mode = loopOf(c.view).thread
    const thread = threadNotes(c.session, c.view, id)
    const inner = { ...box, x: box.x + 1, columns: box.columns - 1 }
    y = drawThread(frame, inner, y, end, { notes: thread, now: c.now, ...(mode?.findingId === id ? { selected: mode.index } : {}) }).y + 1
  }
}
