// Turns fallow's JSON into Findings (schema v3 and later). Every field is
// checked by hand: a native build throws on an unchecked cast where Node
// would not.
import { findingId, uniqueIds } from "../core/id.ts"
import type { Action, Diagnostic, Finding, Location, RunResult } from "../core/types.ts"
import { arr, num, obj, parseEnvelope, requireSection, str, strs } from "./json.ts"
import type { Obj } from "./json.ts"

export function actions(v: unknown): Action[] {
  return arr(v).map((a) => {
    const o = obj(a)
    const comment = str(o["comment"])
    return {
      type: str(o["type"]),
      autoFixable: o["auto_fixable"] === true,
      description: str(o["description"]),
      ...(comment ? { comment } : {}),
    }
  })
}

export const ENGINE = "fallow"

/**
 * fallow's `workspace_diagnostics`: warnings about the run itself. One with
 * `degrades_analysis` (a file that did not parse, node_modules missing)
 * means findings may be missing, so a client must not count them as fixed.
 */
export function diagnostics(v: unknown): Diagnostic[] {
  return arr(v).map((d) => {
    const o = obj(d)
    const path = str(o["path"])
    return {
      code: str(o["kind"]),
      message: str(o["message"]),
      ...(path ? { path } : {}),
      degradesAnalysis: o["degrades_analysis"] === true,
    }
  })
}

/** Arrays under a dead-code object that are not findings. */
const NOT_FINDINGS = new Set(["workspace_diagnostics", "next_steps"])

/**
 * One dead-code finding per item of every array in a dead-code object: the
 * `check` of a combined report, or `dead_code` of an audit. New fallow
 * sections show without a code change. Each result is paired with its raw
 * item, so a caller can read fields the Finding does not keep.
 */
export function deadCodeSections(check: Obj): Array<{ finding: Finding; raw: Obj }> {
  const out: Array<{ finding: Finding; raw: Obj }> = []
  for (const [section, items] of Object.entries(check)) {
    if (NOT_FINDINGS.has(section)) continue
    for (const item of arr(items)) out.push({ finding: deadCode(section, item), raw: obj(item) })
  }
  return out
}

function deadCode(section: string, item: unknown): Finding {
  const o = obj(item)
  const kind = str(o["kind"])
  // Some sections omit kind, and re_export_cycles uses it for the cycle's
  // shape; the section name is the real identity then.
  // A class or enum member's kind (class_method) names the member, not the rule.
  const member = str(o["member_name"])
  const rule = kind === "" || kind === "multi-node" || kind === "self-loop" || member !== "" ? section.replaceAll("_", "-") : kind
  const files = strs(o["files"])
  const origin = obj(arr(o["imported_from"])[0])
  const path = str(o["path"]) || files[0] || str(origin["path"])
  const parent = str(o["parent_name"])
  const symbol = member !== "" ? (parent ? `${parent}.${member}` : member) : str(o["export_name"]) || str(o["package_name"]) || str(o["specifier"]) || undefined
  let detail: string | undefined
  if (section === "circular_dependencies") detail = [...files, files[0]].filter((f) => f !== undefined).join(" → ")
  if (section === "re_export_cycles") detail = files.join(" → ")
  if (section === "boundary_violations") detail = `${str(o["boundary_name"])} ⇒ ${str(o["import_path"])}`
  const workspaces = strs(o["used_in_workspaces"])
  if (workspaces.length > 0) detail = `used in: ${workspaces.join(", ")}`
  const line = num(o["line"]) || num(origin["line"])
  return {
    id: findingId([ENGINE, rule, path, symbol ?? line, detail]),
    engine: ENGINE,
    rule,
    type: "dead-code",
    at: { path, line },
    ...(symbol ? { symbol } : {}),
    ...(detail ? { detail } : {}),
    actions: actions(o["actions"]),
  }
}

export function location(v: unknown): Location {
  const o = obj(v)
  return { path: str(o["file"]), line: num(o["start_line"]), endLine: num(o["end_line"]) }
}

export function clone(v: unknown): Finding {
  const o = obj(v)
  const instances = arr(o["instances"]).map(location)
  const fingerprint = str(o["fingerprint"])
  const suggestedName = str(o["suggested_name"])
  return {
    id: findingId([ENGINE, "clone", fingerprint]),
    engine: ENGINE,
    rule: "duplicate-code",
    type: "clone",
    at: instances[0] ?? { path: "", line: 0 },
    fingerprint,
    ...(suggestedName ? { suggestedName } : {}),
    instances,
    lines: num(o["line_count"]),
    tokens: num(o["token_count"]),
    actions: actions(o["actions"]),
  }
}

export function complexity(v: unknown): Finding {
  const o = obj(v)
  const path = str(o["path"])
  const symbol = str(o["name"])
  const severity = str(o["severity"])
  return {
    id: findingId([ENGINE, "complexity", path, symbol]),
    engine: ENGINE,
    rule: "complexity",
    type: "complexity",
    at: { path, line: num(o["line"]) },
    symbol,
    cyclomatic: num(o["cyclomatic"]),
    cognitive: num(o["cognitive"]),
    lineCount: num(o["line_count"]),
    exceeded: str(o["exceeded"]),
    ...(severity ? { severity } : {}),
  }
}

function hotspot(v: unknown): Finding {
  const o = obj(v)
  const path = str(o["path"])
  return {
    id: findingId([ENGINE, "hotspot", path]),
    engine: ENGINE,
    rule: "hotspot",
    type: "hotspot",
    at: { path, line: 1 },
    score: num(o["score"]),
    commits: num(o["commits"]),
    complexityDensity: num(o["complexity_density"]),
    fanIn: num(o["fan_in"]),
    trend: str(o["trend"]),
  }
}

function target(v: unknown): Finding {
  const o = obj(v)
  const path = str(o["path"])
  const category = str(o["category"])
  return {
    id: findingId([ENGINE, "target", path, category]),
    engine: ENGINE,
    rule: "refactor-target",
    type: "target",
    at: { path, line: 1 },
    recommendation: str(o["recommendation"]),
    category,
    priority: str(o["priority"]),
    effort: str(o["effort"]),
  }
}

/** Parses fallow's combined JSON report (schema v3). Throws on text that is not JSON. */
export function parseReport(text: string): RunResult {
  const root = parseEnvelope(text)
  requireSection(root, "check", "dupes", "health")
  const health = obj(root["health"])
  const findings: Finding[] = deadCodeSections(obj(root["check"])).map((d) => d.finding)
  for (const g of arr(obj(root["dupes"])["clone_groups"])) findings.push(clone(g))
  for (const c of arr(health["findings"])) findings.push(complexity(c))
  for (const h of arr(health["hotspots"])) findings.push(hotspot(h))
  for (const t of arr(health["targets"])) findings.push(target(t))

  const score = obj(health["health_score"])
  const diags = diagnostics(root["workspace_diagnostics"])
  return {
    engineVersion: str(root["version"]),
    elapsedMs: num(root["elapsed_ms"]),
    findings: uniqueIds(findings),
    ...(diags.length > 0 ? { diagnostics: diags } : {}),
    ...("score" in score ? { healthScore: { score: num(score["score"]), grade: str(score["grade"]) } } : {}),
  }
}

