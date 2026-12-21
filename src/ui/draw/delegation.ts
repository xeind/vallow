// Findings handed to an agent (wave2-usecases §2): a working row shows a
// small wave and "pi"; after the agent's re-run a fixed finding leaves a
// ghost row that settles to ✓ and fades out, and one still there shows ✗.
import { type Finding, type Panel, panelOf, type Session } from "../../core/types.ts"

export type RowWork =
  | { state: "working"; agent: string; since: number }
  /** `at`: when the agent's re-run settled it, for the ✗ landing. */
  | { state: "remaining"; agent: string; at: number }

/** What an agent is doing about each finding still in the result, by finding id. */
export function workOf(s: Session): Map<string, RowWork> {
  const out = new Map<string, RowWork>()
  for (const d of s.delegations) {
    for (const id of d.findingIds) {
      if (!d.outcome) out.set(id, { state: "working", agent: d.agent, since: d.startedAt })
      else if (d.outcome.remaining.includes(id) && !out.has(id)) out.set(id, { state: "remaining", agent: d.agent, at: d.outcome.at })
    }
  }
  return out
}

// The last finding seen for each id handed to an agent or carrying notes,
// for the ghost row and a fixed finding's thread once the result drops it.
const seen = new Map<string, Finding>()

export function rememberTracked(s: Session): void {
  const ids = new Set([...s.delegations.flatMap((d) => d.findingIds), ...s.notes.map((n) => n.findingId)])
  if (ids.size === 0) return
  for (const f of s.result?.findings ?? []) if (ids.has(f.id)) seen.set(f.id, f)
}

/** The finding as last seen in this run, or undefined (it left before Vallow started). */
export function lastSeen(id: string): Finding | undefined {
  return seen.get(id)
}

export interface Ghost {
  finding: Finding
  agent: string
  /** Time from delegation to the agent's re-run, ms. */
  tookMs: number
  /** Time since the agent's re-run, ms: motion's handOff turns it into brightness, and 0 removes it. */
  ageMs: number
}

/** Fixed findings of a panel, settled at or before `now`; the newest come first. */
export function ghostsOf(s: Session, panel: Panel, now: number): Ghost[] {
  const out: Ghost[] = []
  for (const d of s.delegations) {
    if (!d.outcome || now < d.outcome.at) continue
    for (const id of d.outcome.fixed) {
      const f = seen.get(id)
      if (f && panelOf(f) === panel) out.push({ finding: f, agent: d.agent, tookMs: d.outcome.at - d.startedAt, ageMs: now - d.outcome.at })
    }
  }
  return out.sort((a, b) => a.ageMs - b.ageMs)
}
