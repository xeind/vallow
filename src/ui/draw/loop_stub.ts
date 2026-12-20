// Stand-in for ux's wave-3 ViewState fields, as ux posted them in
// REQUESTS.md ("wave3 loop, ux shapes"), until they land in state.ts.
// Delete this file then and read the fields from ViewState.
import type { Note, Session } from "../../core/types.ts"
import type { ViewState } from "../state.ts"

export interface ComposerView {
  findingId: string
  replyTo?: string
  text: string
}

export interface AgentEntryView {
  label: string
  /** Dim text on the right: the agent's kind, "copy", "new". */
  detail?: string
}

export interface LoopView {
  composer?: ComposerView
  thread?: { findingId: string; index: number }
  agentPicker?: { index: number; entries: AgentEntryView[] }
}

export const loopOf = (v: ViewState): ViewState & LoopView => v as ViewState & LoopView
export const overlayOf = (v: ViewState): string | undefined => v.overlay

/** ux's threadNotes: each root oldest first, then its replies oldest first; agent notes left out when hidden. */
export function threadNotes(s: Session, v: ViewState, findingId: string): Note[] {
  const notes = s.notes.filter((n) => n.findingId === findingId && (n.author === "user" || v.agentNotesShown))
  const ids = new Set(notes.map((n) => n.id))
  const rootOf = (n: Note): string => {
    let cur = n
    for (let hops = 0; cur.replyTo !== undefined && ids.has(cur.replyTo) && hops < notes.length; hops++) {
      const parent = notes.find((x) => x.id === cur.replyTo)
      if (!parent) break
      cur = parent
    }
    return cur.id
  }
  const out: Note[] = []
  for (const root of notes.filter((n) => rootOf(n) === n.id)) {
    out.push(root, ...notes.filter((n) => n !== root && rootOf(n) === root.id))
  }
  return out
}
