// One saved JSON fixture per fallow command, parsed offline, plus live runs
// against the vallow.nvim fixture projects where fallow is installed.
// Fixtures come from fallow 3.33.1:
//   fixture/        fallow dead-code --trace src/a.ts:usedFn, --trace-dependency lodash,
//                   trace --path src/index.ts src/a.ts, inspect --file src/a.ts, explain unused-exports
//   fixture-health/ fallow --score (health-*.json), audit --base b9ebb20~1 (audit-*.json)
//   flags-*.json    a two-file scratch project with two env-var flags, flags --retirement
import assert from "node:assert/strict"
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { test } from "node:test"
import type { Finding } from "../core/types.ts"
import { parseAudit } from "./audit.ts"
import { isDegraded } from "../core/types.ts"
import { parseReport } from "./convert.ts"
import { issueType, parseExplanation } from "./explain.ts"
import { fallowEngine } from "./fallow.ts"
import { parseFlags } from "./flags.ts"
import { parseInspection } from "./inspect.ts"
import { runFallow } from "./run.ts"
import { applyInsert, suppressEdit } from "./suppress.ts"
import { parseTrace } from "./trace.ts"
import { checkVersion, compareVersions, MIN_VERSION, parseVersion, supports } from "./version.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

const here = new URL(".", import.meta.url).pathname
const fixtureText = (name: string): string => readFileSync(`${here}testdata/${name}`, "utf8")

const nvim = new URL("../../../vallow.nvim/tests/", import.meta.url).pathname
const hasFallow = spawnSync("fallow", ["--version"]).status === 0
const hasNvim = existsSync(`${nvim}fixture`)
const live = { skip: !hasFallow && "fallow not on PATH" }
const liveProject = { skip: (!hasFallow && "fallow not on PATH") || (!hasNvim && "../vallow.nvim not found") }

function count(findings: Finding[], type: Finding["type"]): number {
  return findings.filter((f) => f.type === type).length
}

// --- version

test("version: 3.33.1 output is supported; older and unreadable output warn", () => {
  const ok = checkVersion(fixtureText("version-3.33.1.txt"))
  assert.deepEqual(ok, { version: "3.33.1", supported: true })
  const old = checkVersion("fallow 3.2.9\n")
  assert.equal(old.supported, false)
  assert.match(old.warning ?? "", /3\.2\.9 is older than 3\.3\.0/)
  assert.equal(checkVersion("command not found").supported, false)
  assert.equal(checkVersion(`fallow ${MIN_VERSION.join(".")}`).supported, true)
})

test("version: numbers compare as numbers, and features have a floor", () => {
  assert.ok(compareVersions(parseVersion("fallow 3.10.0")!, parseVersion("fallow 3.9.9")!) > 0)
  assert.equal(supports("3.23.9", "trace-path"), false)
  assert.equal(supports("3.24.0", "trace-path"), true)
  assert.equal(supports("3.29.0", "flags-retirement"), false)
  assert.equal(supports("3.30.0", "flags-retirement"), true)
  assert.equal(supports("", "flags-retirement"), true)
})

// --- combined report of the health fixture

test("health-3.33.1.json: dead code, a clone and four complexity findings", () => {
  const r = parseReport(fixtureText("health-3.33.1.json"))
  assert.equal(r.engineVersion, "3.33.1")
  assert.equal(count(r.findings, "dead-code"), 2)
  assert.equal(count(r.findings, "clone"), 1)
  assert.equal(count(r.findings, "complexity"), 4)
})

test("health-3.33.1.json: complexity findings carry fallow's severity", () => {
  const cx = parseReport(fixtureText("health-3.33.1.json")).findings.flatMap((f) => (f.type === "complexity" ? [[f.symbol, f.severity]] : []))
  assert.deepEqual(cx, [["classify", "critical"], ["formatReportOne", "high"], ["formatReportThree", "high"], ["formatReportTwo", "high"]])
})

test("severity: absent from the report means absent on the finding", () => {
  const raw = JSON.parse(fixtureText("health-3.33.1.json"))
  delete raw.health.findings[0].severity
  const f = parseReport(JSON.stringify(raw)).findings.find((x) => x.type === "complexity")
  assert.ok(f?.type === "complexity" && !("severity" in f))
})

test("degraded-3.33.1.json: a file that did not parse is a degrading diagnostic", () => {
  const r = parseReport(fixtureText("degraded-3.33.1.json"))
  const parse = r.diagnostics?.find((d) => d.code === "source-parse-degraded")
  assert.ok(parse)
  assert.equal(parse.path, "src/b.ts")
  assert.equal(parse.degradesAnalysis, true)
  assert.match(parse.message, /Parsed 'src\/b\.ts' with 1 error/)
  assert.equal(isDegraded(r), true)
})

test("diagnostics: informational ones do not degrade; a report with none has no key", () => {
  const raw = JSON.parse(fixtureText("degraded-3.33.1.json"))
  raw.workspace_diagnostics = raw.workspace_diagnostics.filter((d: { kind: string }) => d.kind === "boundaries-not-configured")
  const info = parseReport(JSON.stringify(raw))
  assert.equal(info.diagnostics?.length, 1)
  assert.equal(isDegraded(info), false)
  delete raw.workspace_diagnostics
  assert.equal("diagnostics" in parseReport(JSON.stringify(raw)), false)
})

test("diagnostics: audit reads them from its dead_code section", () => {
  const a = parseAudit(fixtureText("audit-3.33.1.json"))
  assert.deepEqual(a.diagnostics?.map((d) => d.code), ["node-modules-missing", "boundaries-not-configured", "rule-packs-not-configured"])
  assert.equal(isDegraded(a), true)
})

// --- suppress

function deadFinding(): Finding {
  const f = parseReport(fixtureText("fixture-3.33.1.json")).findings.find((x) => x.type === "dead-code" && x.rule === "unused-exports")
  assert.ok(f)
  return f
}

test("suppress: inserts fallow's comment above the finding, with its indent", () => {
  const f = deadFinding()
  const source = ["a", "b", "c", "d", "e", "f", "  export const unusedFn = 1", "h"].join("\n")
  const r = suppressEdit(f, "/p/src/a.ts", source)
  assert.ok(r.ok)
  assert.deepEqual(r.edit, { path: "/p/src/a.ts", line: 7, text: "  // fallow-ignore-next-line unused-export" })
  const out = applyInsert(source, r.edit).split("\n")
  assert.equal(out[6], "  // fallow-ignore-next-line unused-export")
  assert.equal(out[7], "  export const unusedFn = 1")
  assert.equal(out.length, 9)
})

test("suppress: keeps CRLF, and refuses JSON, stale lines and findings with no comment", () => {
  const f = deadFinding()
  const crlf = "1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\n"
  const r = suppressEdit(f, "/p/a.ts", crlf)
  assert.ok(r.ok)
  assert.equal(applyInsert(crlf, r.edit).split("\r\n")[6], "// fallow-ignore-next-line unused-export")

  assert.equal(suppressEdit(f, "/p/package.json", "{}").ok, false)
  const stale = suppressEdit(f, "/p/a.ts", "one line")
  assert.ok(!stale.ok && /changed since/.test(stale.reason))

  const hot = parseReport(fixtureText("combined-v3.json")).findings.find((x) => x.type === "hotspot")
  assert.ok(hot)
  const none = suppressEdit(hot, "/p/a.ts", "x")
  assert.ok(!none.ok && /no suppression/.test(none.reason))
})

test("suppress: clones use their own comment; complexity uses the fallback", () => {
  const all = parseReport(fixtureText("health-3.33.1.json")).findings
  const clone = all.find((x) => x.type === "clone")
  const cx = all.find((x) => x.type === "complexity")
  assert.ok(clone && cx)
  const src = "x\n".repeat(60)
  const a = suppressEdit(clone, "/p/c.ts", src)
  assert.ok(a.ok && a.edit.text === "// fallow-ignore-next-line code-duplication")
  const b = suppressEdit(cx, "/p/c.ts", src)
  assert.ok(b.ok && b.edit.text === "// fallow-ignore-next-line complexity")
})

test("suppress: the engine reads the file and returns the edit without writing", async () => {
  const dir = temporaryFolder("vallow-suppress-")
  const file = join(dir, "a.ts")
  const source = "x\n".repeat(10)
  writeFileSync(file, source)
  const f = deadFinding()
  const r = await fallowEngine().suppress(dir, { ...f, at: { path: "a.ts", line: 3 } })
  assert.ok(r.ok && r.edit.path === file && r.edit.line === 3)
  assert.equal(readFileSync(file, "utf8"), source)
  const missing = await fallowEngine().suppress(dir, { ...f, at: { path: "gone.ts", line: 3 } })
  assert.equal(missing.ok, false)
})

// --- explain

test("explain-3.33.1.json: fields", () => {
  const e = parseExplanation(fixtureText("explain-3.33.1.json"))
  assert.ok(e)
  assert.equal(e.id, "fallow/unused-export")
  assert.equal(e.name, "Unused Exports")
  assert.ok(e.rationale !== "" && e.howToFix !== "" && e.docs.startsWith("https://"))
})

test("explain: an unknown issue type is undefined; other errors throw", () => {
  assert.equal(parseExplanation(`{"error":true,"message":"unknown issue type 'x'. Try values"}`), undefined)
  assert.throws(() => parseExplanation(`{"error":true,"message":"broken"}`), /fallow: broken/)
})

test("explain: Vallow rule names map to fallow issue types", () => {
  assert.equal(issueType("duplicate-code"), "code-duplication")
  assert.equal(issueType("unused-exports"), "unused-exports")
  assert.equal(issueType("hotspot"), "")
})

test("explain: the engine asks fallow once per rule and never for hotspots", async () => {
  const dir = temporaryFolder("vallow-fake-")
  const log = join(dir, "calls")
  const script = join(dir, "fallow")
  writeFileSync(script, `#!/bin/sh\necho "$@" >> '${log}'\ncat '${here}testdata/explain-3.33.1.json'\n`)
  chmodSync(script, 0o755)
  const engine = fallowEngine(script)
  const [a, b] = await Promise.all([engine.explain("unused-exports"), engine.explain("unused-exports")])
  assert.equal(a?.name, "Unused Exports")
  assert.equal(a, b)
  await engine.explain("unused-exports")
  assert.equal(await engine.explain("hotspot"), undefined)
  assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 1)
})

// --- audit

test("audit-3.33.1.json: seven findings, all introduced by the branch", () => {
  const a = parseAudit(fixtureText("audit-3.33.1.json"))
  assert.ok(a.audit)
  assert.equal(a.audit.verdict, "fail")
  assert.equal(a.audit.base, "b9ebb20~1")
  assert.equal(a.engineVersion, "3.33.1")
  assert.equal(a.audit.changedFiles, 49)
  assert.deepEqual([count(a.findings, "dead-code"), count(a.findings, "clone"), count(a.findings, "complexity")], [2, 1, 4])
  assert.equal(a.audit.introduced.length, 7)
  const ids = new Set(a.findings.map((f) => f.id))
  assert.equal(ids.size, 7)
  assert.ok(a.audit.introduced.every((id) => ids.has(id)))
})

test("audit: only items marked introduced are listed", () => {
  const raw = JSON.parse(fixtureText("audit-3.33.1.json"))
  for (const item of raw.dead_code.unused_exports) item.introduced = false
  raw.complexity.findings[0].introduced = false
  const a = parseAudit(JSON.stringify(raw))
  assert.equal(a.findings.length, 7)
  assert.equal(a.audit?.introduced.length, 5)
})

// --- flags

test("flags-3.33.1.json: one finding per flag, with sites, reasons and the suppress action", () => {
  const flags = parseFlags(fixtureText("flags-3.33.1.json"))
  assert.deepEqual(flags.map((f) => f.name), ["FEATURE_NEW_CHECKOUT", "ENABLE_BANNER"])
  const [first] = flags
  assert.ok(first)
  assert.deepEqual(first.at, { path: "src/index.ts", line: 2 })
  assert.equal(first.kind, "environment_variable")
  assert.equal(first.ageDays, 0)
  assert.deepEqual(first.reasons, ["single-read-site"])
  assert.ok(first.actions.some((a) => a.comment === "// fallow-ignore-next-line feature-flag"))
  assert.notEqual(flags[0]?.id, flags[1]?.id)
})

test("flags: reads of one flag join into one finding; no retirement section is fine", () => {
  const raw = JSON.parse(fixtureText("flags-3.33.1.json"))
  delete raw.retirement
  raw.feature_flags.push({ ...raw.feature_flags[0], line: 40 })
  const flags = parseFlags(JSON.stringify(raw))
  assert.equal(flags.length, 2)
  assert.deepEqual(flags[0]?.sites.map((s) => s.line), [2, 40])
  assert.equal(flags[0]?.ageDays, undefined)
  assert.deepEqual(flags[0]?.reasons, [])
})

// --- trace

test("trace-export-3.33.1.json", () => {
  const t = parseTrace("export", fixtureText("trace-export-3.33.1.json"))
  assert.deepEqual(t, {
    type: "export",
    file: "src/a.ts",
    exportName: "usedFn",
    used: true,
    fileReachable: true,
    entryPoint: false,
    references: [{ file: "src/index.ts", kind: "named import" }],
    reExportChains: [],
    reason: "Used by 1 file(s)",
  })
})

test("trace-dependency-3.33.1.json", () => {
  const t = parseTrace("dependency", fixtureText("trace-dependency-3.33.1.json"))
  assert.deepEqual(t, {
    type: "dependency",
    name: "lodash",
    used: false,
    importCount: 0,
    usedInScripts: false,
    importedBy: [],
    typeOnlyImportedBy: [],
    unusedIn: ["package.json"],
  })
})

test("trace-path-3.33.1.json", () => {
  const t = parseTrace("path", fixtureText("trace-path-3.33.1.json"))
  assert.deepEqual(t, {
    type: "path",
    from: "src/index.ts",
    to: "src/a.ts",
    reachable: true,
    hops: [{ from: "src/index.ts", to: "src/a.ts", line: 2, typeOnly: false, dynamic: false }],
    reason: "src/index.ts reaches src/a.ts in 1 hop",
  })
})

test("trace: a fallow error envelope throws", () => {
  assert.throws(() => parseTrace("path", `{"error":true,"message":"file not found"}`), /fallow: file not found/)
})

// --- inspect

test("inspect-3.33.1.json: identity, exports, importers and two dead-code findings", () => {
  const i = parseInspection(fixtureText("inspect-3.33.1.json"))
  assert.equal(i.file, "src/a.ts")
  assert.equal(i.reachable, true)
  assert.deepEqual([i.exportCount, i.importCount, i.importedByCount], [3, 0, 1])
  assert.deepEqual(i.exports.map((e) => [e.name, e.typeOnly, e.referenceCount]), [["Dead", true, 0], ["usedFn", false, 1], ["unusedFn", false, 0]])
  assert.deepEqual(i.importedBy, ["src/index.ts"])
  assert.deepEqual(i.findings.map((f) => f.rule).sort(), ["unused-exports", "unused-types"])
  assert.deepEqual(i.health, { functions: 3, aboveThreshold: 0, cyclomaticLimit: 20, cognitiveLimit: 15 })
})

// --- live runs

test("live: version", live, async () => {
  const v = await fallowEngine().version()
  assert.equal(v.supported, true)
  assert.match(v.version, /^\d+\.\d+\.\d+$/)
})

test("live: run counts on both vallow.nvim fixtures", liveProject, async () => {
  const engine = fallowEngine()
  const a = await engine.run(`${nvim}fixture`, { args: [] })
  assert.deepEqual([count(a.findings, "dead-code"), count(a.findings, "clone"), count(a.findings, "complexity")], [4, 0, 0])
  const b = await engine.run(`${nvim}fixture-health`, { args: ["--score"] })
  assert.deepEqual([count(b.findings, "dead-code"), count(b.findings, "clone"), count(b.findings, "complexity")], [2, 1, 4])
})

test("live: explain, trace and inspect on fixture/", liveProject, async () => {
  const engine = fallowEngine()
  const root = `${nvim}fixture`
  assert.equal((await engine.explain("unused-exports"))?.id, "fallow/unused-export")
  assert.equal((await engine.explain("duplicate-code"))?.id, "fallow/code-duplication")
  const t = await engine.trace(root, { type: "export", file: "src/a.ts", name: "unusedFn" })
  assert.ok(t.type === "export" && !t.used)
  const d = await engine.trace(root, { type: "dependency", name: "lodash" })
  assert.ok(d.type === "dependency" && !d.used)
  const p = await engine.trace(root, { type: "path", from: "src/index.ts", to: "src/a.ts" })
  assert.ok(p.type === "path" && p.reachable && p.hops.length === 1)
  const i = await engine.inspect(root, "src/a.ts")
  assert.equal(i.findings.length, 2)
})

test("live: flags on fixture-health find none", liveProject, async () => {
  assert.deepEqual(await fallowEngine().flags(`${nvim}fixture-health`, { args: [] }), [])
})

const hasBase = spawnSync("git", ["-C", nvim, "rev-parse", "--verify", "--quiet", "b9ebb20~1"]).status === 0
test("live: audit marks seven findings as introduced", { skip: (!hasFallow && "fallow not on PATH") || (!hasNvim && "../vallow.nvim not found") || (!hasBase && "base commit not in vallow.nvim") }, async () => {
  const a = await fallowEngine().audit(`${nvim}fixture-health`, { base: "b9ebb20~1", args: [] })
  assert.equal(a.audit?.verdict, "fail")
  assert.equal(a.findings.length, 7)
  assert.equal(a.audit?.introduced.length, 7)
})

// --- review-2 S7 and S9

test("circular dependency: the cycle comes from `files`, closed back to the first", () => {
  const f = parseReport(fixtureText("health-3.33.1.json")).findings.find((x) => x.type === "dead-code" && x.rule === "circular-dependencies")
  assert.ok(f && f.type === "dead-code")
  assert.equal(f.detail, "src/a.ts → src/b.ts → src/a.ts")
})

test("class members and unlisted dependencies: name and first location from fallow's fields", () => {
  const found = parseReport(fixtureText("members-unlisted-3.33.1.json")).findings.filter((x) => x.type === "dead-code")
  const member = found.find((f) => f.rule === "unused-class-members")
  assert.ok(member)
  assert.equal(member.symbol, "Chrome.viewport")
  assert.deepEqual(member.at, { path: "gui/scripts/cdp.ts", line: 59 })
  const unlisted = found.find((f) => f.rule === "unlisted-dependencies")
  assert.ok(unlisted)
  assert.equal(unlisted.symbol, "@e2e-dev/core")
  assert.deepEqual(unlisted.at, { path: "gui/e2e/support/gui.ts", line: 5 })
})

// --- audit 9: a fallow that hangs, and a report without its sections

test("audit 9: a fallow that never answers is stopped, its child too, and says so", async () => {
  const dir = temporaryFolder("vallow-hang-")
  const script = join(dir, "fallow")
  writeFileSync(script, `#!/bin/sh\nprintf '{"kind":'\nsh -c 'echo $$ > ${dir}/pid; exec sleep 30'\n`)
  chmodSync(script, 0o755)
  await assert.rejects(runFallow(script, [], { timeoutMs: 2000 }), { message: "fallow: no answer after 2 s, so Vallow stopped it" })
  const pid = Number(readFileSync(join(dir, "pid"), "utf8"))
  const exists = () => {
    try {
      return process.kill(pid, 0)
    } catch {
      return false
    }
  }
  // A killed process keeps its pid until the system reaps it.
  for (let i = 0; i < 100 && exists(); i++) await new Promise((r) => setTimeout(r, 20))
  assert.throws(() => process.kill(pid, 0), /ESRCH/)
})

test("audit 9: a report with none of its sections is an error, not zero findings", () => {
  const raw = JSON.parse(fixtureText("health-3.33.1.json"))
  const { check, dupes, health, ...rest } = raw
  assert.throws(() => parseReport(JSON.stringify(rest)), /^Error: fallow: the report has no check, dupes or health section/)
  assert.throws(() => parseReport("[]"), /no check, dupes or health/)
  // `vallow -- --only dead-code` gives one section
  assert.ok(parseReport(JSON.stringify({ ...rest, check })).findings.length > 0)
  assert.deepEqual(parseReport(JSON.stringify({ ...rest, dupes: { clone_groups: [] } })).findings, [])
})

test("audit 9: a branch review without sections is clean only when no file changed", () => {
  const { dead_code, duplication, complexity, ...rest } = JSON.parse(fixtureText("audit-3.33.1.json"))
  assert.deepEqual(parseAudit(JSON.stringify({ ...rest, verdict: "pass", changed_files_count: 0 })).findings, [])
  assert.throws(() => parseAudit(JSON.stringify(rest)), /^Error: fallow: the report has no dead_code, duplication or complexity section/)
  assert.throws(() => parseAudit("{}"), /no dead_code, duplication or complexity/)
})
