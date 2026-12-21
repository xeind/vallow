// A finding's comment threads: each root note, then its replies indented
// under it. A resolved thread draws dim behind a ✓. Detail and the notes
// column both draw them; thread mode marks the selected note.
import { type Frame, type Rect, text, widthOf, wrap } from "tui"
import { isDegraded, type Note, type Session } from "../../core/types.ts"
import { threadNotes, type ViewState } from "../state.ts"
import { ink, type Role } from "../theme/roles.ts"
import { lastSeen } from "./delegation.ts"
import { ago } from "./detail.ts"
import { cloneNames, show } from "./model.ts"

/** Who wrote a note: "◆ agy" for a named agent, "◆ agent" without a name, "✎ you". */
export function authorOf(n: Note): string {
  return n.author === "agent" ? `◆ ${n.agentName ?? "agent"}` : "✎ you"
}

export interface ThreadOptions {
  /** Notes in thread order (threadNotes). */
  notes: readonly Note[]
  now: number
  /** Index into `notes` of the selected note, in thread mode. */
  selected?: number
}

interface Block {
  note: Note
  reply: boolean
  resolved: boolean
  body: string[]
}

function blocksOf(o: ThreadOptions, columns: number): Block[] {
  const resolved = new Set(o.notes.filter((n) => n.resolvedAt !== undefined).map((n) => n.id))
  let root: Note | undefined
  return o.notes.map((note) => {
    if (note.replyTo === undefined) root = note
    const reply = note.replyTo !== undefined
    // a reply sits two columns in, under the root's bar
    return { note, reply, resolved: root !== undefined && resolved.has(root.id), body: wrap(note.body, Math.max(8, columns - (reply ? 4 : 2))) }
  })
}

/** Rows the threads need at `columns`, with every line shown. */
export function threadHeight(o: ThreadOptions, columns: number): number {
  return blocksOf(o, columns).reduce((n, b) => n + 1 + b.body.length, 0)
}

/**
 * Draws the threads from row `y` of `box` down to `end`. When they do not
 * fit, the oldest go first, but never the selected note. Returns how many
 * notes stayed hidden above, and the next free row.
 */
export function drawThread(frame: Frame, box: Rect, y: number, end: number, o: ThreadOptions): { hidden: number; y: number } {
  const blocks = blocksOf(o, box.columns)
  const height = (b: Block) => 1 + b.body.length
  let first = 0
  let total = blocks.reduce((n, b) => n + height(b), 0)
  while (total > end - y && first < blocks.length - 1 && (o.selected === undefined || first < o.selected)) {
    total -= height(blocks[first] as Block)
    first++
  }
  for (let i = first; i < blocks.length && y < end; i++) {
    const b = blocks[i] as Block
    const on = i === o.selected
    const agent = b.note.author === "agent"
    const role: Role = b.resolved ? "dim" : agent ? "accent" : "warn"
    const x0 = box.x + (b.reply ? 2 : 0)
    if (on) text(frame, box.x - 1, y, "▌", ink(frame, { fg: "accent" }), { ...box, x: box.x - 1, columns: box.columns + 1 })
    let x = x0
    if (b.reply) x = text(frame, x, y, "↳ ", ink(frame, { fg: "faint" }), box)
    else if (b.resolved) x = text(frame, x, y, "✓ ", ink(frame, { fg: "good" }), box)
    x = text(frame, x, y, authorOf(b.note), ink(frame, { fg: role, bold: on || !b.resolved }), box)
    const when = `  ${ago(b.note.createdAt, o.now)}${!b.reply && b.resolved ? " · resolved" : ""}`
    if (x + widthOf(when) <= box.x + box.columns) text(frame, x, y, when, ink(frame, { fg: "dim" }), box)
    y++
    for (const line of b.body) {
      if (y >= end) break
      text(frame, x0, y, "│ ", ink(frame, { fg: on ? "accent" : role }), box)
      text(frame, x0 + 2, y++, line, ink(frame, { fg: b.resolved ? "dim" : "text" }), box)
    }
  }
  return { hidden: first, y }
}

/**
 * Findings that left the result but still carry comment threads, newest
 * activity first. A degraded run counts them too: the answers must stay
 * readable, and goneSummary says the finding may come back.
 */
export function goneThreads(s: Session, v: ViewState): string[] {
  if (!s.result) return []
  const live = new Set(s.result.findings.map((f) => f.id))
  const out: string[] = []
  for (const n of [...s.notes].reverse()) {
    if (live.has(n.findingId) || out.includes(n.findingId)) continue
    if (threadNotes(s, v, n.findingId).length > 0) out.push(n.findingId)
  }
  return out
}

/** The name of a finding that left the result: as last seen in this run, else its first comment's words. */
export function goneName(s: Session, v: ViewState, findingId: string): string {
  const f = lastSeen(findingId)
  if (f) return show({ finding: f, at: f.at, depth: 0 }, cloneNames(s)).title
  const first = threadNotes(s, v, findingId)[0]?.body.split("\n")[0]
  return first ? `“${first}”` : findingId
}

export interface GoneSummary {
  /** Threads still open, and threads resolved, on findings that left the result. */
  open: number
  answered: number
  /** The run was incomplete: the findings may only be missing, and may come back. */
  degraded: boolean
  /** For Detail: "✎ 1 open, ✓ 2 answered on fixed findings". */
  text: string
  /** For the status line: "✓ 2 answered", or "✎ 1 on fixed findings" while none is answered. */
  short: string
}

export function goneSummary(s: Session, v: ViewState): GoneSummary | undefined {
  const ids = goneThreads(s, v)
  if (ids.length === 0 || !s.result) return undefined
  const roots = ids.flatMap((id) => threadNotes(s, v, id).filter((n) => n.replyTo === undefined))
  const open = roots.filter((n) => n.resolvedAt === undefined).length
  const answered = roots.length - open
  const degraded = isDegraded(s.result)
  const where = degraded ? "findings missing from this run" : "fixed findings"
  const parts = [...(open > 0 ? [`✎ ${open} open`] : []), ...(answered > 0 ? [`✓ ${answered} answered`] : [])]
  return { open, answered, degraded, text: `${parts.join(", ")} on ${where}`, short: answered > 0 ? `✓ ${answered} answered` : `✎ ${open} on ${degraded ? "missing" : "fixed"} findings` }
}
