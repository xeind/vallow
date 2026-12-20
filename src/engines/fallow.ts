// The fallow engine: runs `fallow --format json` (schema v3) and turns its
// combined report into Findings. Every field is checked by hand: a native
// build throws on an unchecked cast where Node would not.
import { execFile } from "node:child_process"
import { findingId, uniqueIds } from "../core/id.ts"
import type { Action, Engine, Finding, Location, RunResult } from "../core/types.ts"

type Obj = Record<string, unknown>

function obj(v: unknown): Obj {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {}
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}
function str(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : ""
}
function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0
}
function strs(v: unknown): string[] {
  return arr(v).map(str).filter((s) => s !== "")
}

function actions(v: unknown): Action[] {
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

const ENGINE = "fallow"

function deadCode(section: string, item: unknown): Finding {
  const o = obj(item)
  const kind = str(o["kind"])
  // Some sections omit kind, and re_export_cycles uses it for the cycle's
  // shape; the section name is the real identity then.
  const rule = kind === "" || kind === "multi-node" || kind === "self-loop" ? section.replaceAll("_", "-") : kind
  const files = strs(o["files"])
  const path = str(o["path"]) || files[0] || ""
  const symbol = str(o["export_name"]) || str(o["package_name"]) || str(o["specifier"]) || undefined
  let detail: string | undefined
  if (section === "circular_dependencies") detail = strs(o["cycle"]).join(" → ")
  if (section === "re_export_cycles") detail = files.join(" → ")
  if (section === "boundary_violations") detail = `${str(o["boundary_name"])} ⇒ ${str(o["import_path"])}`
  const workspaces = strs(o["used_in_workspaces"])
  if (workspaces.length > 0) detail = `used in: ${workspaces.join(", ")}`
  const line = num(o["line"])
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

function location(v: unknown): Location {
  const o = obj(v)
  return { path: str(o["file"]), line: num(o["start_line"]), endLine: num(o["end_line"]) }
}

function clone(v: unknown): Finding {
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

function complexity(v: unknown): Finding {
  const o = obj(v)
  const path = str(o["path"])
  const symbol = str(o["name"])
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
  const root = obj(JSON.parse(text))
  const check = obj(root["check"])
  const health = obj(root["health"])
  const findings: Finding[] = []
  // Every array under `check` is a dead-code section, so new fallow
  // sections show without a code change.
  for (const [section, items] of Object.entries(check)) {
    for (const item of arr(items)) findings.push(deadCode(section, item))
  }
  for (const g of arr(obj(root["dupes"])["clone_groups"])) findings.push(clone(g))
  for (const c of arr(health["findings"])) findings.push(complexity(c))
  for (const h of arr(health["hotspots"])) findings.push(hotspot(h))
  for (const t of arr(health["targets"])) findings.push(target(t))

  const score = obj(health["health_score"])
  return {
    engineVersion: str(root["version"]),
    elapsedMs: num(root["elapsed_ms"]),
    findings: uniqueIds(findings),
    ...("score" in score ? { healthScore: { score: num(score["score"]), grade: str(score["grade"]) } } : {}),
  }
}

export function fallowEngine(command = "fallow"): Engine {
  return {
    name: ENGINE,
    run: (root, opts) =>
      new Promise((resolve, reject) => {
        const args = ["--format", "json", "--quiet", "--root", root, ...opts.args]
        execFile(command, args, { maxBuffer: 256 * 1024 * 1024, ...(opts.signal ? { signal: opts.signal } : {}) }, (err, stdout, stderr) => {
          // fallow exits non-zero when it finds issues; only an empty
          // stdout is a failure.
          if (stdout.trim() === "") {
            reject(new Error(`fallow: ${stderr.trim() || err?.message || "no output"}`))
            return
          }
          try {
            resolve(parseReport(stdout))
          } catch (e) {
            reject(new Error(`fallow: unreadable JSON: ${e instanceof Error ? e.message : String(e)}`))
          }
        })
      }),
  }
}
