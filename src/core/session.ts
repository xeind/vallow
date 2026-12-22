// The session reducer: the only code that changes a Session. Clients send
// SessionActions; views read the Session and never change it.
import { isDegraded, type Delegation, type Mark, type Note, type RunResult, type Session } from "./types.ts"

export type SessionAction =
  | { type: "run-started"; at: number }
  | { type: "run-finished"; at: number; result: RunResult }
  | { type: "run-failed"; at: number; error: string }
  | { type: "focus"; findingId: string }
  | { type: "note-added"; note: Note }
  | { type: "note-removed"; noteId: string }
  | { type: "note-resolved"; noteId: string; at: string }
  | { type: "note-reopened"; noteId: string }
  /** Replaces a mark with the same id. */
  | { type: "mark-added"; mark: Mark }
  /** Clears the finding's marks, or every mark without findingId. */
  | { type: "marks-cleared"; findingId?: string }
  /** Replaces a delegation with the same id. */
  | { type: "suppressed"; findingId: string }
  /** An undone suppress: the finding counts again. */
  | { type: "unsuppressed"; findingId: string }
  | { type: "delegated"; delegation: Delegation }
  /** Its agent did not start: the findings are free again. */
  | { type: "delegation-dropped"; id: string }
  /** Records which of its findings the last run still reports. Only the agent's own re-run sends it. */
  | { type: "delegation-settled"; id: string; at: number }

export function createSession(root: string, engine: string): Session {
  return { root, engine, run: { state: "idle" }, notes: [], marks: [], delegations: [], suppressed: [] }
}

export function reduce(s: Session, a: SessionAction): Session {
  switch (a.type) {
    case "run-started":
      return { ...s, run: { state: "running", startedAt: a.at } }
    case "run-finished": {
      const startedAt = s.run.state === "running" ? s.run.startedAt : a.at
      const ids = a.result.findings.map((f) => f.id)
      const focus = s.focus !== undefined && ids.includes(s.focus) ? s.focus : undefined
      const live = new Set(ids)
      return {
        ...s,
        marks: isDegraded(a.result) ? s.marks : s.marks.filter((m) => live.has(m.findingId)),
        run: { state: "done", finishedAt: a.at, durationMs: a.at - startedAt },
        result: a.result,
        resultFrom: startedAt,
        baseline: s.baseline ?? (isDegraded(a.result) ? undefined : ids),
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
    case "note-resolved":
    case "note-reopened": {
      const root = threadRoot(s.notes, a.noteId)
      if (!root) return s
      return {
        ...s,
        notes: s.notes.map((n) => {
          if (n.id !== root.id) return n
          if (a.type === "note-resolved") return { ...n, resolvedAt: a.at }
          const { resolvedAt: _, ...open } = n
          return open
        }),
      }
    }
    case "note-removed": {
      // Removing a note removes its replies too, so no reply points at nothing.
      const gone = new Set([a.noteId])
      for (let grew = true; grew; ) {
        grew = false
        for (const n of s.notes) {
          if (n.replyTo !== undefined && gone.has(n.replyTo) && !gone.has(n.id)) {
            gone.add(n.id)
            grew = true
          }
        }
      }
      return { ...s, notes: s.notes.filter((n) => !gone.has(n.id)) }
    }
    case "mark-added":
      return { ...s, marks: [...s.marks.filter((m) => m.id !== a.mark.id), a.mark] }
    case "suppressed":
      return s.suppressed.includes(a.findingId) ? s : { ...s, suppressed: [...s.suppressed, a.findingId] }
    case "unsuppressed":
      return { ...s, suppressed: s.suppressed.filter((id) => id !== a.findingId) }
    case "delegated":
      return { ...s, delegations: [...s.delegations.filter((d) => d.id !== a.delegation.id), a.delegation] }
    case "delegation-dropped":
      return { ...s, delegations: s.delegations.filter((d) => d.id !== a.id) }
    case "delegation-settled": {
      const target = s.delegations.find((d) => d.id === a.id)
      // On a degraded run the delegation stays open, so a broken file never reads as a fix.
      if (!target || target.outcome || !s.result || isDegraded(s.result)) return s
      const now = new Set((s.result?.findings ?? []).map((f) => f.id))
      const outcome = {
        at: a.at,
        fixed: target.findingIds.filter((id) => !now.has(id)),
        remaining: target.findingIds.filter((id) => now.has(id)),
      }
      return { ...s, delegations: s.delegations.map((d) => (d.id === a.id ? { ...d, outcome } : d)) }
    }
    case "marks-cleared": {
      const { findingId } = a
      return { ...s, marks: findingId === undefined ? [] : s.marks.filter((m) => m.findingId !== findingId) }
    }
  }
}

/** The root note of the thread that holds noteId. */
export function threadRoot(notes: readonly Note[], noteId: string): Note | undefined {
  let n = notes.find((x) => x.id === noteId)
  for (let hops = 0; n?.replyTo !== undefined && hops < notes.length; hops++) {
    const parent = notes.find((x) => x.id === n?.replyTo)
    if (!parent) break
    n = parent
  }
  return n
}

/** Root notes by the user that no one has resolved: what an agent should answer. */
export function openUserThreads(s: Session): Note[] {
  return s.notes.filter((n) => n.author === "user" && n.replyTo === undefined && n.resolvedAt === undefined)
}

/** Ids from the first run that the latest run no longer reports. */
export function fixedIds(s: Session): string[] {
  // A degraded run can miss findings that still exist; never count those as fixed.
  if (!s.baseline || !s.result || isDegraded(s.result)) return []
  const now = new Set(s.result.findings.map((f) => f.id))
  return s.baseline.filter((id) => !now.has(id) && !s.suppressed.includes(id))
}
