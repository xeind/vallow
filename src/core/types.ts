// The shapes every Vallow client shares: the TUI, the session CLI, the agent
// skill and vallow.nvim. Engines produce Findings; the session owns the rest.

export interface Location {
  path: string
  line: number
  endLine?: number
}

export interface Action {
  type: string
  autoFixable: boolean
  description: string
  comment?: string
}

interface FindingBase {
  /** Stable across re-runs while the finding exists: see findingId(). */
  id: string
  engine: string
  /** The engine's own name for the issue, e.g. "unused-export". */
  rule: string
  at: Location
}

export interface DeadCodeFinding extends FindingBase {
  type: "dead-code"
  /** Export, package or specifier name, when the finding has one. */
  symbol?: string
  /** Cycle chain, boundary, workspaces. */
  detail?: string
  actions: Action[]
}

export interface CloneFinding extends FindingBase {
  type: "clone"
  fingerprint: string
  suggestedName?: string
  /** Every copy of the block; `at` is the first. */
  instances: Location[]
  lines: number
  tokens: number
  actions: Action[]
}

export interface ComplexityFinding extends FindingBase {
  type: "complexity"
  symbol: string
  cyclomatic: number
  cognitive: number
  lineCount: number
  exceeded: string
}

export interface HotspotFinding extends FindingBase {
  type: "hotspot"
  score: number
  commits: number
  complexityDensity: number
  fanIn: number
  trend: string
}

export interface TargetFinding extends FindingBase {
  type: "target"
  recommendation: string
  category: string
  priority: string
  effort: string
}

export interface FlagFinding extends FindingBase {
  type: "flag"
  name: string
  /** "environment_variable", "sdk_call", "config_object" and so on. */
  kind: string
  confidence?: string
  /** Days since the oldest surviving read site; only with `flags --retirement`. */
  ageDays?: number
  /** Why fallow thinks the flag can go, e.g. "single-read-site". */
  reasons: string[]
  sites: Location[]
  actions: Action[]
}

export type Finding = DeadCodeFinding | CloneFinding | ComplexityFinding | HotspotFinding | TargetFinding | FlagFinding

export type Panel = "dead-code" | "dupes" | "health"

export function panelOf(f: Finding): Panel {
  switch (f.type) {
    case "dead-code":
      return "dead-code"
    case "clone":
      return "dupes"
    case "complexity":
    case "hotspot":
    case "target":
    case "flag":
      return "health"
  }
}

export interface RunResult {
  engineVersion: string
  elapsedMs: number
  findings: Finding[]
  healthScore?: { score: number; grade: string }
}

export interface RunOptions {
  /** Passed through to the engine, e.g. ["--production"]. */
  args: string[]
  signal?: AbortSignal
}

export interface Engine {
  name: string
  run(root: string, opts: RunOptions): Promise<RunResult>
}

/** Text a user or an agent pinned to a finding, like a Hunk review comment. */
export interface Note {
  id: string
  author: "user" | "agent"
  findingId: string
  body: string
  createdAt: string
}

export type MarkTone = "info" | "warning" | "error" | "dim"

/** An agent's highlight on a finding, like `hunk session highlight`. */
export interface Mark {
  id: string
  findingId: string
  tone: MarkTone
  label?: string
  createdAt: string
}

export type RunState =
  | { state: "idle" }
  | { state: "running"; startedAt: number }
  | { state: "done"; finishedAt: number; durationMs: number }
  | { state: "failed"; finishedAt: number; error: string }

export interface Session {
  root: string
  engine: string
  run: RunState
  result?: RunResult
  /** Finding ids of the first successful run: what "fixed" is measured against. */
  baseline?: string[]
  notes: Note[]
  marks: Mark[]
  focus?: string
}
