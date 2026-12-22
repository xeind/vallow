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
  /** fallow's own grade: "critical", "high" or "moderate"; absent when fallow gives none. */
  severity?: string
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

/** Present when the run compared a branch with its base (`fallow audit`). */
export interface AuditSummary {
  base: string
  verdict: string
  changedFiles: number
  /** Ids of the findings the branch introduced; the rest were already there. */
  introduced: string[]
}

/** An engine warning about the run itself, such as a file that did not parse. */
export interface Diagnostic {
  code: string
  message: string
  path?: string
  /** True when findings may be missing because of it, so they cannot count as fixed. */
  degradesAnalysis: boolean
}

export interface RunResult {
  engineVersion: string
  elapsedMs: number
  findings: Finding[]
  healthScore?: { score: number; grade: string }
  audit?: AuditSummary
  diagnostics?: Diagnostic[]
}

export function isDegraded(r: RunResult): boolean {
  return (r.diagnostics ?? []).some((d) => d.degradesAnalysis)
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
  /** The note this one answers; a thread is a root note and its replies. */
  replyTo?: string
  /** Set when the thread is done; only root notes are resolved. */
  resolvedAt?: string
  /** Which agent wrote it ("agy", "pi"…), when author is "agent" and it is known. */
  agentName?: string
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

/** Findings handed to an agent, and what the agent's re-run showed. */
export interface Delegation {
  id: string
  findingIds: string[]
  agent: string
  /** The Rex block the agent runs in; null when the prompt was copied instead. */
  pane: string | null
  startedAt: number
  outcome?: { at: number; fixed: string[]; remaining: string[] }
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
  /** When the run behind `result` started: a file saved later may have moved its lines. */
  resultFrom?: number
  /** Finding ids of the first successful run: what "fixed" is measured against. */
  baseline?: string[]
  notes: Note[]
  marks: Mark[]
  delegations: Delegation[]
  /** Ids the user suppressed: they leave fallow's report without being fixed. */
  suppressed: string[]
  focus?: string
}
