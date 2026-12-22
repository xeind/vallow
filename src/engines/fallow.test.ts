import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import type { Finding, RunResult } from "../core/types.ts"
import { fallowEngine, parseReport } from "./fallow.ts"

const here = new URL(".", import.meta.url).pathname
const load = (name: string): RunResult => parseReport(readFileSync(`${here}testdata/${name}`, "utf8"))

function counts(r: RunResult): Record<Finding["type"], number> {
  const c = { "dead-code": 0, clone: 0, complexity: 0, hotspot: 0, target: 0, flag: 0 }
  for (const f of r.findings) c[f.type]++
  return c
}

// Expected counts come from Go v1's parser on the same files:
// go run ./scratch/compare_go src/engines/testdata/<file>
test("combined-v3.json gives the same counts as Go v1", () => {
  const r = load("combined-v3.json")
  assert.deepEqual(counts(r), { "dead-code": 1, clone: 2, complexity: 2, hotspot: 2, target: 1, flag: 0 })
  const dead = r.findings.find((f) => f.type === "dead-code")
  assert.equal(dead?.type === "dead-code" && dead.symbol, "@astrojs/mdx")
  const clone = r.findings.find((f) => f.type === "clone")
  assert.ok(clone?.type === "clone")
  assert.ok(clone.at.path !== "" && clone.at.line > 0 && (clone.at.endLine ?? 0) > 0)
  assert.ok(clone.lines > 0 && clone.instances.length >= 2)
  const hot = r.findings.find((f) => f.type === "hotspot")
  assert.ok(hot?.type === "hotspot" && hot.score > 0)
  const t = r.findings.find((f) => f.type === "target")
  assert.ok(t?.type === "target" && t.priority !== "")
})

test("fallow 3.33.1 fixture report gives the same counts as Go v1", () => {
  const r = load("fixture-3.33.1.json")
  assert.equal(r.engineVersion, "3.33.1")
  assert.deepEqual(counts(r), { "dead-code": 4, clone: 0, complexity: 0, hotspot: 0, target: 0, flag: 0 })
  assert.deepEqual(r.findings.map((f) => f.rule).sort(), ["unresolved-imports", "unused-dependencies", "unused-exports", "unused-types"])
})

test("ids are unique and identical across two parses", () => {
  const a = load("combined-v3.json").findings.map((f) => f.id)
  const b = load("combined-v3.json").findings.map((f) => f.id)
  assert.deepEqual(a, b)
  assert.equal(new Set(a).size, a.length)
})

test("text that is not JSON and JSON of another shape both throw", () => {
  assert.throws(() => parseReport("fallow: crashed"))
  assert.throws(() => parseReport(`{"check": 3, "dupes": []}`), /no check, dupes or health section/)
})

const hasFallow = spawnSync("fallow", ["--version"]).status === 0
const fixture = new URL("../../../vallow.nvim/tests/fixture", import.meta.url).pathname

test("the engine runs fallow on a project", { skip: (!hasFallow && "fallow not on PATH") || (!existsSync(fixture) && "../vallow.nvim not found") }, async () => {
  const r = await fallowEngine().run(fixture, { args: [] })
  assert.equal(counts(r)["dead-code"], 4)
})

test("the engine reports a missing fallow command", async () => {
  await assert.rejects(fallowEngine("fallow-does-not-exist").run(".", { args: [] }), /^Error: fallow: /)
})
