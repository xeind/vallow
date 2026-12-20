// Findings handed to an agent (wave2-usecases §2): a working row shows a
// small wave and "pi"; after the agent's re-run a fixed finding leaves a
// ghost row that settles to ✓ and fades out, and one still there shows ✗.
import { type Finding, type Panel, panelOf, type Session } from "../../core/types.ts"
/** How long a fixed finding's ghost stays, fading, after the agent's re-run. */
export const SETTLE_MS = 2400

export type RowWork =
  | { state: "working"; agent: string; since: number }
  | { state: "remaining"; agent: string }

/** What an agent is doing about each finding still in the result, by finding id. */
export function workOf(s: Session): Map<string, RowWork> {
  const out = new Map<string, RowWork>()
  for (const d of s.delegations) {
    for (const id of d.findingIds) {
      if (!d.outcome) out.set(id, { state: "working", agent: d.agent, since: d.startedAt })
      else if (d.outcome.remaining.includes(id) && !out.has(id)) out.set(id, { state: "remaining", agent: d.agent })
    }
  }
  return out
}

// The last finding seen for each delegated id: once the agent fixes it, the
// result no longer has it, and the ghost row is drawn from this.
const seen = new Map<string, Finding>()

export function rememberDelegated(s: Session): void {
  const ids = new Set(s.delegations.flatMap((d) => d.findingIds))
  if (ids.size === 0) return
  for (const f of s.result?.findings ?? []) if (ids.has(f.id)) seen.set(f.id, f)
}

export interface Ghost {
  finding: Finding
  agent: string
  /** Time from delegation to the agent's re-run, ms. */
  tookMs: number
  /** 1 just settled, 0 gone. */
  life: number
}

/** Fixed findings of a panel still fading out at `now`. */
export function ghostsOf(s: Session, panel: Panel, now: number): Ghost[] {
  const out: Ghost[] = []
  for (const d of s.delegations) {
    if (!d.outcome) continue
    const age = now - d.outcome.at
    if (age < 0 || age >= SETTLE_MS) continue
    for (const id of d.outcome.fixed) {
      const f = seen.get(id)
      if (f && panelOf(f) === panel)
        out.push({ finding: f, agent: d.agent, tookMs: d.outcome.at - d.startedAt, life: 1 - age / SETTLE_MS })
    }
  }
  return out
}
