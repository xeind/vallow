// Rows settle after a re-run: a finding that went away stays a moment where it
// was, struck through, fading; a new one comes in on an accent tint that fades.
// The first result settles nothing, nor does a finding an agent works on (its
// ✓ / ✗ is handOff's), nor a panel where more than MAX_ROW_CHANGES rows changed.
import { easeOut, type Frame } from "tui"
import { type Finding, type Panel, panelOf, type RunResult, type Session } from "../../core/types.ts"
import { rowsOf, type ViewState } from "../state.ts"
import { type Clock, createShots } from "./clock.ts"

export const LEAVE_MS = 300
export const ARRIVE_MS = 600
export const MAX_ROW_CHANGES = 12

export interface Leaving {
  finding: Finding
  /** Its row in the panel's list before the re-run: where ui draws the ghost. */
  index: number
  /** 1 as it leaves, 0 gone: struck through all along, its colour going to faint. */
  level: number
}

export interface RowMotion {
  /** Diffs a new result against the last one; call it every frame. */
  observe(frame: Frame, session: Session, view: ViewState): void
  /** Rows of `panel` still leaving, by index. */
  leaving(frame: Frame, panel: Panel): Leaving[]
  /** How strong a new row's accent tint is, 1 as it comes in, 0 at rest. */
  arriving(frame: Frame, findingId: string): number
}

export function createRowMotion(clock: Clock): RowMotion {
  let last: { session: Session; view: ViewState } | undefined
  let gone: { finding: Finding; panel: Panel; index: number; start: number }[] = []
  const tints = createShots<string>(clock)

  function settle(frame: Frame, before: Session, view: ViewState, after: Session, result: RunResult): void {
    const was = before.result?.findings ?? []
    const delegated = new Set([...before.delegations, ...after.delegations].flatMap((d) => d.findingIds))
    const now = new Set(result.findings.map((f) => f.id))
    const old = new Set(was.map((f) => f.id))
    const left = was.filter((f) => !now.has(f.id) && !delegated.has(f.id))
    const came = result.findings.filter((f) => !old.has(f.id) && !delegated.has(f.id))
    const changes = (p: Panel) => [...left, ...came].filter((f) => panelOf(f) === p).length
    for (const f of left) {
      const panel = panelOf(f)
      if (changes(panel) > MAX_ROW_CHANGES) continue
      const index = rowsOf(before, view, panel).findIndex((r) => r.depth === 0 && r.finding.id === f.id)
      if (index >= 0) gone.push({ finding: f, panel, index, start: frame.time })
    }
    for (const f of came) if (changes(panelOf(f)) <= MAX_ROW_CHANGES) tints.start(f.id, frame.time)
  }

  return {
    observe(frame, session, view) {
      if (last?.session.result && session.result && session.result !== last.session.result)
        settle(frame, last.session, last.view, session, session.result)
      last = { session, view }
    },
    leaving(frame, panel) {
      const out: Leaving[] = []
      gone = gone.filter((g) => {
        const p = clock.progress(frame, g.start, LEAVE_MS)
        if (p >= 1) return false
        if (g.panel === panel) out.push({ finding: g.finding, index: g.index, level: 1 - easeOut(p) })
        return true
      })
      return out
    },
    arriving(frame, findingId) {
      const p = tints.at(frame, findingId, ARRIVE_MS)
      return p === undefined ? 0 : 1 - easeOut(p)
    },
  }
}
