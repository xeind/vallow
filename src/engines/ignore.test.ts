// Ignore edits: each scope against saved config files, plus a live check
// that fallow stops reporting the finding once the edit is applied.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import type { DeadCodeFinding, Finding } from "../core/types.ts"
import { fallowEngine } from "./fallow.ts"
import { ignoreEdit, matchBracket, readConfig } from "./ignore.ts"

const here = new URL(".", import.meta.url).pathname
const text = (name: string): string => readFileSync(`${here}testdata/${name}`, "utf8")
const nvim = new URL("../../../vallow.nvim/tests/", import.meta.url).pathname
const hasFallow = spawnSync("fallow", ["--version"]).status === 0
const live = { skip: (!hasFallow && "fallow not on PATH") || (!existsSync(`${nvim}fixture-health`) && "../vallow.nvim not found") }

function deadCode(rule: string, path: string, symbol: string): DeadCodeFinding {
  return { id: "x", engine: "fallow", rule, type: "dead-code", at: { path, line: 1 }, symbol, actions: [] }
}
const exportFinding = deadCode("unused-exports", "src/b.ts", "useA")
const depFinding = deadCode("unused-dependencies", "package.json", "left-pad")

function ok(f: Finding, scope: "export" | "file" | "dependency", existing?: { path: string; text: string }) {
  const r = ignoreEdit(f, scope, existing)
  assert.ok(r.ok, r.ok ? "" : r.reason)
  return r.edit
}

test("ignore: with no config, .fallowrc.json is created for each scope", () => {
  const e = ok(exportFinding, "export")
  assert.deepEqual([e.path, e.before], [".fallowrc.json", ""])
  assert.deepEqual(JSON.parse(e.after), { ignoreExports: [{ file: "src/b.ts", exports: ["useA"] }] })
  assert.deepEqual(JSON.parse(ok(exportFinding, "file").after), { ignoreFindings: ["src/b.ts"] })
  assert.deepEqual(JSON.parse(ok(depFinding, "dependency").after), { ignoreDependencies: ["left-pad"] })
})

test("ignore: an empty object gets the key, indented", () => {
  const e = ok(depFinding, "dependency", { path: ".fallowrc.json", text: text("ignore/empty.json") })
  assert.equal(e.after, '{\n  "ignoreDependencies": [\n    "left-pad"\n  ]\n}\n')
})

test("ignore: a jsonc file keeps its comments; the entry goes before a trailing comment", () => {
  const src = text("ignore/commented.jsonc")
  const file = ok(exportFinding, "file", { path: ".fallowrc.jsonc", text: src }).after
  assert.ok(file.includes('"src/generated/**",\n    "src/b.ts" // codegen'))
  const dep = ok(depFinding, "dependency", { path: ".fallowrc.jsonc", text: src }).after
  assert.ok(dep.includes("// entry points fallow cannot see"))
  assert.ok(dep.includes("/* exports kept for the plugin API */"))
  assert.ok(dep.includes('"ignoreDependencies": [\n    "left-pad"'))
  for (const out of [file, dep]) assert.ok(matchBracket(out, out.indexOf("{")) === out.lastIndexOf("}"))
})

test("ignore: an export joins the rule for its file, or adds a rule for a new file", () => {
  const src = { path: ".fallowrc.jsonc", text: text("ignore/commented.jsonc") }
  const same = ok(deadCode("unused-exports", "src/api.ts", "other"), "export", src).after
  assert.ok(same.includes('"exports": ["handler", "other"]'))
  const other = ok(exportFinding, "export", src).after
  assert.ok(other.includes('{ "file": "src/api.ts", "exports": ["handler"] },\n    { "file": "src/b.ts", "exports": ["useA"] }'))
})

test("ignore: an entry already listed is refused, not duplicated", () => {
  const r = ignoreEdit(deadCode("unused-exports", "src/api.ts", "handler"), "export", { path: ".fallowrc.jsonc", text: text("ignore/commented.jsonc") })
  assert.deepEqual(r, { ok: false, reason: "already in .fallowrc.jsonc" })
})

test("ignore: CRLF files keep CRLF", () => {
  const e = ok(depFinding, "dependency", { path: ".fallowrc.json", text: '{\r\n  "entry": []\r\n}\r\n' })
  assert.ok(!/[^\r]\n/.test(e.after))
})

test("ignore: wrong scope or finding type says why", () => {
  assert.match(String((ignoreEdit(exportFinding, "dependency") as { reason: string }).reason), /not a dependency/)
  assert.match(String((ignoreEdit(depFinding, "export") as { reason: string }).reason), /not an export/)
  const clone = { id: "c", engine: "fallow", rule: "duplicate-code", type: "clone", at: { path: "a", line: 1 }, fingerprint: "f", instances: [], lines: 1, tokens: 1, actions: [] } as Finding
  assert.equal(ignoreEdit(clone, "file").ok, false)
})

// --- which config fallow reads, asked of fallow itself

const asksFallow = { skip: !hasFallow && "fallow not on PATH" }

/** A project holding `files`, with `root` inside it: what ignoring an export there gives. */
async function ignoreIn(files: Record<string, string>, root = ".") {
  const dir = mkdtempSync(join(tmpdir(), "vallow-ignore-config-"))
  try {
    mkdirSync(join(dir, root), { recursive: true })
    writeFileSync(join(dir, root, "package.json"), '{"name":"x"}')
    for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body)
    return ignoreEdit(exportFinding, "file", await readConfig(join(dir, root)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test("ignore edits the JSON config fallow loads, .fallowrc.json before .fallowrc.jsonc", asksFallow, async () => {
  const path = async (files: Record<string, string>) => {
    const r = await ignoreIn(files)
    return r.ok ? r.edit.path : r.reason
  }
  assert.equal(await path({}), ".fallowrc.json")
  assert.equal(await path({ ".fallowrc.jsonc": "{}" }), ".fallowrc.jsonc")
  assert.equal(await path({ ".fallowrc.json": "{}", ".fallowrc.jsonc": "{}" }), ".fallowrc.json")
})

test("ignore never creates a config over one it cannot edit", asksFallow, async () => {
  const toml = 'ignoreDependencies = ["a"]\n'
  for (const name of ["fallow.toml", ".fallow.toml"])
    assert.deepEqual(await ignoreIn({ [name]: toml }), { ok: false, reason: `fallow reads ${name} here; add the entry there by hand` })
  const parent = await ignoreIn({ ".fallowrc.json": "{}" }, "packages/app")
  assert.match(parent.ok ? "" : parent.reason, /^fallow reads \/.*\/\.fallowrc\.json here; add the entry there by hand$/)
  const broken = await ignoreIn({ ".fallowrc.json": "{ nope" })
  assert.match(broken.ok ? "" : broken.reason, /Failed to parse config file/)
})

test("ignore asks the fallow command Vallow was started with", async () => {
  const r = ignoreEdit(depFinding, "export", await readConfig(tmpdir(), "/nonexistent/fallow"))
  assert.match(r.ok ? "" : r.reason, /nonexistent\/fallow/)
})

// --- live: apply the edit in a scratch copy and run fallow again

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "vallow-ignore-test-"))
  cpSync(`${nvim}fixture-health`, dir, { recursive: true, filter: (s) => !s.endsWith("/.fallow") })
  return dir
}

async function ignoredAfter(dir: string, pick: (fs: Finding[]) => Finding | undefined, scope: "export" | "file" | "dependency", config?: string) {
  const engine = fallowEngine()
  if (config) writeFileSync(join(dir, ".fallowrc.jsonc"), config)
  const found = (await engine.run(dir, { args: [] })).findings
  const target = pick(found)
  assert.ok(target, "finding is reported before the edit")
  const r = await engine.ignore(dir, target, scope)
  assert.ok(r.ok, r.ok ? "" : r.reason)
  writeFileSync(join(dir, r.edit.path), r.edit.after)
  const again = (await engine.run(dir, { args: [] })).findings
  return again.some((f) => f.id === target.id)
}

test("live: ignoring an export stops fallow reporting it", live, async () => {
  const dir = scratch()
  try {
    const pick = (fs: Finding[]) => fs.find((f) => f.type === "dead-code" && f.symbol === "useA")
    assert.equal(await ignoredAfter(dir, pick, "export"), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("live: ignoring a file, in an existing .fallowrc.jsonc, stops its findings", live, async () => {
  const dir = scratch()
  try {
    const pick = (fs: Finding[]) => fs.find((f) => f.type === "dead-code" && f.symbol === "useA")
    assert.equal(await ignoredAfter(dir, pick, "file", '{\n  // kept\n  "entry": ["src/index.ts"]\n}\n'), false)
    assert.ok(readFileSync(join(dir, ".fallowrc.jsonc"), "utf8").includes("// kept"))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("live: ignoring a dependency stops fallow reporting it", live, async () => {
  const dir = scratch()
  try {
    const pkgPath = join(dir, "package.json")
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>
    writeFileSync(pkgPath, JSON.stringify({ ...pkg, dependencies: { "left-pad": "1.3.0" } }))
    mkdirSync(join(dir, "node_modules/left-pad"), { recursive: true })
    writeFileSync(join(dir, "node_modules/left-pad/package.json"), '{"name":"left-pad","version":"1.3.0"}')
    const pick = (fs: Finding[]) => fs.find((f) => f.type === "dead-code" && f.symbol === "left-pad")
    assert.equal(await ignoredAfter(dir, pick, "dependency"), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
