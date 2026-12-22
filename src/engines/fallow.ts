// The fallow engine. `run` reads the combined report (`fallow --format json`);
// the other methods cover the rest of what fallow tells a user: version,
// suppress, explain, audit, flags, trace and inspect. The parsers live in
// the files beside this one and take text, so tests feed them saved JSON.
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import type { Engine, Finding, FlagFinding, RunOptions, RunResult } from "../core/types.ts"
import { parseAudit } from "./audit.ts"
import { ENGINE, parseReport } from "./convert.ts"
import { issueType, parseExplanation } from "./explain.ts"
import { fixPreview } from "./fix.ts"
import { parseFlags } from "./flags.ts"
import { ignoreEdit, readConfig } from "./ignore.ts"
import { parseInspection } from "./inspect.ts"
import { runFallow } from "./run.ts"
import { suppressEdit } from "./suppress.ts"
import { parseTrace, traceArgs } from "./trace.ts"
import type { Explanation, FixPreview, IgnoreResult, IgnoreScope, Inspection, SuppressResult, Trace, TraceTarget, VersionCheck } from "./types.ts"
import { checkVersion, supports } from "./version.ts"

export { parseReport } from "./convert.ts"

export interface AuditOptions extends RunOptions {
  /** Git ref the branch started from. Omit to let fallow find the merge base. */
  base?: string
}

export interface FallowEngine extends Engine {
  /** Reads `fallow --version` once and says whether Vallow supports it. */
  version(): Promise<VersionCheck>
  /** The edit that inserts fallow's ignore comment for `finding`. Writes nothing. */
  suppress(root: string, finding: Finding): Promise<SuppressResult>
  /** fallow's explanation of a rule, cached per rule. Undefined when fallow has none. */
  explain(rule: string): Promise<Explanation | undefined>
  audit(root: string, opts: AuditOptions): Promise<RunResult>
  flags(root: string, opts: RunOptions): Promise<FlagFinding[]>
  trace(root: string, target: TraceTarget, opts?: Pick<RunOptions, "signal">): Promise<Trace>
  /** The fallow config edit that ignores `finding` in `scope`. Writes nothing. */
  ignore(root: string, finding: Finding, scope: IgnoreScope): Promise<IgnoreResult>
  /** What `fallow fix` would change, made in a temp copy; `findings` fill each plan's `findingId`. */
  fixPreview(root: string, opts?: Pick<RunOptions, "signal"> & { findings?: readonly Finding[] }): Promise<FixPreview>
  /** `file` is relative to `root`. */
  inspect(root: string, file: string, opts?: Pick<RunOptions, "signal">): Promise<Inspection>
}

function parsing<T>(parse: () => T): T {
  try {
    return parse()
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("fallow: ")) throw e
    throw new Error(`fallow: unreadable JSON: ${e instanceof Error ? e.message : String(e)}`)
  }
}

export function fallowEngine(command = "fallow"): FallowEngine {
  let versionCheck: Promise<VersionCheck> | undefined
  const explanations = new Map<string, Promise<Explanation | undefined>>()

  const version = (): Promise<VersionCheck> => {
    versionCheck ??= runFallow(command, ["--version"], { json: false }).then(checkVersion)
    versionCheck.catch(() => {
      versionCheck = undefined
    })
    return versionCheck
  }
  // An unreadable version passes every feature check; the command then fails with fallow's own message.
  const versionText = (): Promise<string> => version().then((v) => v.version, () => "")

  return {
    name: ENGINE,
    version,

    run: async (root, opts) => {
      const text = await runFallow(command, opts.args, { root, ...(opts.signal ? { signal: opts.signal } : {}) })
      return parsing(() => parseReport(text))
    },

    suppress: async (root, finding) => {
      const path = resolve(root, finding.at.path)
      let source: string
      try {
        source = await readFile(path, "utf8")
      } catch (e) {
        return { ok: false, reason: e instanceof Error ? e.message : String(e) }
      }
      return suppressEdit(finding, path, source)
    },

    explain: (rule) => {
      const type = issueType(rule)
      if (type === "") return Promise.resolve(undefined)
      let cached = explanations.get(type)
      if (!cached) {
        cached = runFallow(command, ["explain", type]).then((text) => parsing(() => parseExplanation(text)))
        explanations.set(type, cached)
        cached.catch(() => explanations.delete(type))
      }
      return cached
    },

    audit: async (root, opts) => {
      const args = ["audit", ...(opts.base ? ["--base", opts.base] : []), ...opts.args]
      const text = await runFallow(command, args, { root, ...(opts.signal ? { signal: opts.signal } : {}) })
      return parsing(() => parseAudit(text))
    },

    flags: async (root, opts) => {
      const retirement = supports(await versionText(), "flags-retirement")
      const args = ["flags", ...(retirement ? ["--retirement"] : []), ...opts.args]
      const text = await runFallow(command, args, { root, ...(opts.signal ? { signal: opts.signal } : {}) })
      return parsing(() => parseFlags(text))
    },

    trace: async (root, target, opts) => {
      if (target.type === "path" && !supports(await versionText(), "trace-path")) {
        throw new Error("fallow: tracing an import path needs fallow 3.24 or newer")
      }
      const text = await runFallow(command, traceArgs(target), { root, ...(opts?.signal ? { signal: opts.signal } : {}) })
      return parsing(() => parseTrace(target.type, text))
    },

    ignore: async (root, finding, scope) => ignoreEdit(finding, scope, await readConfig(root, command)),

    fixPreview: (root, opts) => fixPreview(command, root, opts),

    inspect: async (root, file, opts) => {
      const text = await runFallow(command, ["inspect", "--file", file], { root, ...(opts?.signal ? { signal: opts.signal } : {}) })
      return parsing(() => parseInspection(text))
    },
  }
}
