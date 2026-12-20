// The session reducer: the only code that changes a Session. Clients send
// SessionActions; views read the Session and never change it.
import type { Note, RunResult, Session } from "./types.ts"

export type SessionAction =
  | { type: "run-started"; at: number }
  | { type: "run-finished"; at: number; result: RunResult }
  | { type: "run-failed"; at: number; error: string }
  | { type: "focus"; findingId: string }
  | { type: "note-added"; note: Note }
  | { type: "note-removed"; noteId: string }

export function createSession(root: string, engine: string): Session {
  return { root, engine, run: { state: "idle" }, notes: [] }
}

export function reduce(s: Session, a: SessionAction): Session {
  switch (a.type) {
    case "run-started":
      return { ...s, run: { state: "running", startedAt: a.at } }
    case "run-finished": {
      const startedAt = s.run.state === "running" ? s.run.startedAt : a.at
      const ids = a.result.findings.map((f) => f.id)
      const focus = s.focus !== undefined && ids.includes(s.focus) ? s.focus : undefined
      return {
        ...s,
        run: { state: "done", finishedAt: a.at, durationMs: a.at - startedAt },
        result: a.result,
        baseline: s.baseline ?? ids,
        focus,
      }
    }
    case "run-failed":
      // Keep the last result on screen; the failure shows in the status line.
      return { ...s, run: { state: "failed", finishedAt: a.at, error: a.error } }
    case "focus":
      return { ...s, focus: a.findingId }
    case "note-added":
      return { ...s, notes: [...s.notes, a.note] }
    case "note-removed":
      return { ...s, notes: s.notes.filter((n) => n.id !== a.noteId) }
  }
}

/** Ids from the first run that the latest run no longer reports. */
export function fixedIds(s: Session): string[] {
  if (!s.baseline || !s.result) return []
  const now = new Set(s.result.findings.map((f) => f.id))
  return s.baseline.filter((id) => !now.has(id))
}
