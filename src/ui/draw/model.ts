// How a row looks: its title, right-hand note, severity, tree glyph and
// stats. ux's state.ts decides which rows exist and which is selected; this
// file only says how each one reads.
import { basename, dirname } from "node:path"
import type { ComplexityFinding, Finding, Location, Session } from "../../core/types.ts"
import type { Severity } from "../theme/roles.ts"
import type { Group, Row } from "../state.ts"

export interface Shown {
  title: string
  /** Right-hand column: a path, a score or a range. */
  note: string
  /** The note as a number, when it is one: coloured by tier within the list. */
  score?: number
  severity: Severity
  /** Tree glyph for a clone's location: "├─ " or "└─ ". */
  glyph: string
  /** Index into the clone identity colours, or -1. */
  ident: number
  /** Whether the row is a clone with locations to fold. */
  folds: boolean
  stats: [string, string][]
}

export function severityOf(word: string): Severity {
  switch (word.toLowerCase()) {
    case "critical":
    case "high":
    case "severe":
    case "both":
    case "crap":
    case "all":
    case "cognitive_crap":
    case "cyclomatic_crap":
      return 2
    case "moderate":
    case "medium":
    case "cyclomatic":
    case "cognitive":
      return 1
    default:
      return 0
  }
}

/** fallow's grade when given; `exceeded` names thresholds, not how bad, so it is only the fallback. */
export function complexitySeverity(f: ComplexityFinding): Severity {
  if (f.severity === undefined) return severityOf(f.exceeded)
  return f.severity === "critical" ? 2 : f.severity === "high" ? 1 : 0
}

/** Drops empty and zero values so the stats table stays tight. */
function stats(pairs: [string, string | number | undefined][]): [string, string][] {
  return pairs.filter(([, v]) => v !== undefined && v !== "" && v !== 0 && v !== "0").map(([k, v]) => [k, String(v)])
}

const NUMBER = new Intl.NumberFormat("en")
export const count = (n: number): string => NUMBER.format(n)

export const human = (rule: string): string => rule.replaceAll("-", " ").replaceAll("_", " ")
const range = (l: Location) => `${l.line}–${l.endLine ?? l.line}`

/**
 * Names for the clones of a session, biggest first, as Dupes lists them,
 * with "·2" on a repeat, and each clone's identity colour index.
 */
export function cloneNames(s: Session): Map<string, { name: string; ident: number }> {
  const clones = (s.result?.findings ?? []).flatMap((f) => (f.type === "clone" ? [f] : [])).sort((a, b) => b.lines - a.lines)
  const seen = new Map<string, number>()
  const out = new Map<string, { name: string; ident: number }>()
  clones.forEach((c, i) => {
    // fallow's suggested name is often a stray token ("push", "at") or missing
    const [a, b] = c.instances
    const more = c.instances.length > 2 ? ` +${c.instances.length - 2}` : ""
    const base = a && b ? `${basename(a.path)}:${a.line} ↔ ${basename(b.path)}:${b.line}${more}` : (c.suggestedName ?? c.fingerprint)
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    out.set(c.id, { name: n > 1 ? `${base} ·${n}` : base, ident: i })
  })
  return out
}

export function show(row: Row, names: Map<string, { name: string; ident: number }>): Shown {
  const f: Finding = row.finding
  const plain = { score: undefined, severity: 0 as Severity, glyph: "", ident: -1, folds: false }
  switch (f.type) {
    case "dead-code":
      return {
        ...plain,
        title: f.symbol ?? basename(f.at.path),
        // a file finding's title is the file name already: the note says where it lives
        note: f.symbol ? f.at.path : `${dirname(f.at.path)}/`,
        stats: stats([
          ["Rule", human(f.rule)],
          ["File", f.at.path],
          ["Line", f.at.line],
          ["Detail", f.detail],
          ["Fixes", f.actions.map((a) => a.type + (a.autoFixable ? " (auto)" : "")).join(", ")],
        ]),
      }
    case "clone": {
      const { name, ident } = names.get(f.id) ?? { name: f.fingerprint, ident: 0 }
      if (row.depth === 1) {
        const k = f.instances.indexOf(row.at)
        return {
          ...plain,
          title: row.at.path,
          note: range(row.at),
          glyph: k === f.instances.length - 1 ? "└─ " : "├─ ",
          ident,
          stats: stats([
            ["Clone", name],
            ["Lines", f.lines],
            ["Range", range(row.at)],
            ["Copy", k >= 0 ? `${k + 1} of ${f.instances.length}` : undefined],
          ]),
        }
      }
      return {
        ...plain,
        title: name,
        note: `×${f.instances.length} · ${f.lines} lines`,
        ident,
        folds: true,
        stats: stats([
          ["Name", f.suggestedName],
          ["Lines", f.lines],
          ["Tokens", f.tokens],
          ...f.instances.map((l, k): [string, string] => [`Loc ${k + 1}`, `${l.path}:${range(l)}`]),
        ]),
      }
    }
    case "complexity":
      return {
        ...plain,
        title: f.symbol,
        note: f.at.path,
        severity: complexitySeverity(f),
        stats: stats([
          ["File", f.at.path],
          ["Cyclomatic", f.cyclomatic],
          ["Cognitive", f.cognitive],
          ["Lines", f.lineCount],
          ["Severity", f.severity],
          ["Exceeded", f.exceeded],
        ]),
      }
    case "hotspot":
      return {
        ...plain,
        title: f.at.path,
        note: f.score.toFixed(0),
        score: f.score,
        stats: stats([
          ["Score", f.score.toFixed(1)],
          ["Commits", f.commits],
          ["Density", f.complexityDensity.toFixed(2)],
          ["Fan-in", f.fanIn],
          ["Trend", f.trend],
        ]),
      }
    case "target":
      return {
        ...plain,
        title: f.recommendation,
        note: f.at.path,
        severity: severityOf(f.priority),
        stats: stats([
          ["File", f.at.path],
          ["Category", f.category],
          ["Priority", f.priority],
          ["Effort", f.effort],
        ]),
      }
    case "flag":
      return {
        ...plain,
        title: f.name,
        note: f.ageDays !== undefined ? `${f.ageDays}d` : f.at.path,
        ...(f.ageDays !== undefined ? { score: f.ageDays } : {}),
        stats: stats([
          ["File", f.at.path],
          ["Kind", human(f.kind)],
          ["Confidence", f.confidence],
          ["Age", f.ageDays !== undefined ? `${f.ageDays} days` : undefined],
          ["Reasons", f.reasons.map(human).join(", ")],
          ["Sites", f.sites.length > 1 ? f.sites.length : undefined],
        ]),
      }
  }
}

/** Findings in a group, and the worst severity among them. */
export function groupSummary(g: Group): { count: number; worst: Severity } {
  let worst: Severity = 0
  for (const f of g.findings) {
    const s = f.type === "complexity" ? complexitySeverity(f) : f.type === "target" ? severityOf(f.priority) : 0
    if (s > worst) worst = s
  }
  return { count: g.findings.length, worst }
}

export const chipTitle = (g: Group): string => human(g.title)
