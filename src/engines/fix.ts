// `fallow fix`: what it would change, shown without touching the project.
// fallow's dry run lists the planned fixes but no text, so the edit is made
// by running `fallow fix --yes` in a throwaway copy and reading the files back.
import { rmSync } from "node:fs"
import { cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import type { Finding } from "../core/types.ts"
import { arr, obj, parseEnvelope, str, strs } from "./json.ts"
import { runFallow } from "./run.ts"
import type { FileEdit, FixPlan, FixPreview } from "./types.ts"

/** Never copied: large, and fallow reads or rebuilds them. */
const NOT_COPIED = new Set(["node_modules", ".git", ".fallow"])

/** Secrets: .env, .env.local, .envrc. fallow does not need them. */
const isEnvFile = (name: string): boolean => /^\.env(rc|\..+)?$/.test(name)

/** The copies in use. run.ts registers its exit handler first, so fallow has stopped when they go. */
const copies = new Set<string>()
process.on("exit", () => {
  for (const copy of copies) rmSync(copy, { recursive: true, force: true, maxRetries: 3 })
})

interface Parsed {
  plans: FixPlan[]
  /** Project-relative paths that may differ after `fix --yes`. */
  touched: string[]
}

/** The id of the finding a planned fix removes. Undefined when none in `findings` matches. */
function matchFinding(findings: readonly Finding[], type: string, path: string, line: number, name: string | undefined): string | undefined {
  if (name === undefined) return undefined
  for (const f of findings) {
    if (f.type !== "dead-code" || f.symbol !== name) continue
    if (type === "remove_export" && f.at.path === path && f.at.line === line) return f.id
    if (type === "remove_dependency" && f.rule.includes("dependenc")) return f.id
  }
  return undefined
}

export function parseFixPlans(text: string, findings: readonly Finding[] = []): Parsed {
  const root = parseEnvelope(text)
  const plans: FixPlan[] = []
  const touched = new Set<string>()
  for (const raw of arr(root["fixes"])) {
    const o = obj(raw)
    const type = str(o["type"])
    const path = str(o["path"]) || str(o["file"])
    const name = str(o["name"]) || str(o["package"]) || undefined
    const line = typeof o["line"] === "number" ? o["line"] : 0
    const skipped = type === "skipped" || o["skipped"] === true
    const plan: FixPlan = { type, at: { path, line }, status: skipped ? "skipped" : "planned" }
    if (name !== undefined) plan.name = name
    const reason = str(o["skip_reason"])
    if (skipped && reason !== "") plan.skipReason = reason
    const id = matchFinding(findings, type, path, line, name)
    if (id !== undefined) plan.findingId = id
    plans.push(plan)
    if (!skipped) {
      if (path !== "") touched.add(path)
      for (const created of strs(o["created_files"])) touched.add(created)
    }
  }
  return { plans, touched: [...touched] }
}

async function readOrEmpty(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8")
  } catch {
    return ""
  }
}

/**
 * Copies `root` to a temp dir, runs `fix --yes` there and returns the files
 * that differ. node_modules is linked, not copied, so fallow sees the same
 * packages and plans the same fixes as for the real project.
 */
async function editsInCopy(command: string, root: string, touched: string[], signal: AbortSignal | undefined): Promise<FileEdit[]> {
  const copy = await mkdtemp(join(tmpdir(), "vallow-fix-"))
  copies.add(copy)
  try {
    await cp(root, copy, {
      recursive: true,
      // Without it cp points every relative link back into the real project.
      verbatimSymlinks: true,
      filter: (src) => src === root || !(NOT_COPIED.has(basename(src)) || isEnvFile(basename(src))),
    })
    await symlink(join(root, "node_modules"), join(copy, "node_modules")).catch(() => undefined)
    await runFallow(command, ["fix", "--yes"], { root: copy, ...(signal ? { signal } : {}) })
    const edits: FileEdit[] = []
    for (const path of touched) {
      const before = await readOrEmpty(resolve(root, path))
      const after = await readOrEmpty(resolve(copy, path))
      if (before !== after) edits.push({ path, before, after })
    }
    return edits
  } finally {
    await rm(copy, { recursive: true, force: true })
    copies.delete(copy)
  }
}

export async function fixPreview(
  command: string,
  root: string,
  opts: { signal?: AbortSignal; findings?: readonly Finding[] } = {},
): Promise<FixPreview> {
  const absolute = resolve(root)
  const dry = await runFallow(command, ["fix", "--dry-run"], { root: absolute, ...(opts.signal ? { signal: opts.signal } : {}) })
  const { plans, touched } = parseFixPlans(dry, opts.findings)
  if (touched.length === 0) return { plans, files: [] }
  return { plans, files: await editsInCopy(command, absolute, touched, opts.signal) }
}
