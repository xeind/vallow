// Shapes the fallow engine returns beyond core's Finding and RunResult.
// Proposed to core in docs/v2/REQUESTS.md; they move to src/core/types.ts if
// core accepts them.
import type { Finding, RunResult } from "../core/types.ts"

export interface VersionCheck {
  /** "3.33.1", or "" when `fallow --version` printed nothing readable. */
  version: string
  supported: boolean
  /** Set when `supported` is false; a sentence for the footer or a toast. */
  warning?: string
}

/** Insert `text` as a new line before 1-based `line` of `path` (absolute). */
export interface TextInsert {
  path: string
  line: number
  text: string
}

export type SuppressResult = { ok: true; edit: TextInsert } | { ok: false; reason: string }

export interface Explanation {
  /** fallow's id, e.g. "fallow/unused-export". */
  id: string
  name: string
  summary: string
  rationale: string
  example: string
  howToFix: string
  docs: string
}

export interface AuditResult extends RunResult {
  base: string
  /** "pass", "warn" or "fail". */
  verdict: string
  changedFiles: number
  /** Ids of the findings this branch introduced; the rest were already there. */
  introduced: string[]
}

export interface ExportTrace {
  type: "export"
  file: string
  exportName: string
  used: boolean
  fileReachable: boolean
  entryPoint: boolean
  references: Array<{ file: string; kind: string }>
  reExportChains: Array<{ barrel: string; exportedAs: string; referenceCount: number }>
  reason: string
}

export interface DependencyTrace {
  type: "dependency"
  name: string
  used: boolean
  importCount: number
  usedInScripts: boolean
  importedBy: string[]
  typeOnlyImportedBy: string[]
  /** Manifests that declare the package and never use it. */
  unusedIn: string[]
}

export interface PathTrace {
  type: "path"
  from: string
  to: string
  reachable: boolean
  hops: Array<{ from: string; to: string; line: number; typeOnly: boolean; dynamic: boolean }>
  reason: string
}

export type Trace = ExportTrace | DependencyTrace | PathTrace

export type TraceTarget =
  | { type: "export"; file: string; name: string }
  | { type: "dependency"; name: string }
  | { type: "path"; from: string; to: string }

/** Everything fallow knows about one file, from `fallow inspect --file`. */
export interface Inspection {
  file: string
  reachable: boolean
  entryPoint: boolean
  exportCount: number
  importCount: number
  importedByCount: number
  exports: Array<{ name: string; typeOnly: boolean; referenceCount: number }>
  importedBy: string[]
  /** Dead code, clones and complexity findings that touch the file. */
  findings: Finding[]
  health?: { functions: number; aboveThreshold: number; cyclomaticLimit: number; cognitiveLimit: number }
}
