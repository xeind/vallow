// fallow fix preview: dry-run parsing from saved 3.33.1 fixtures, and live
// runs on scratch copies of the vallow.nvim fixture projects. A live test
// also proves the real tree is not written.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { parseReport } from "./convert.ts"
import { fallowEngine } from "./fallow.ts"
import { parseFixPlans } from "./fix.ts"

const here = new URL(".", import.meta.url).pathname
const fixtureText = (name: string): string => readFileSync(`${here}testdata/${name}`, "utf8")

const nvim = new URL("../../../vallow.nvim/tests/", import.meta.url).pathname
const hasFallow = spawnSync("fallow", ["--version"]).status === 0
const liveProject = { skip: (!hasFallow && "fallow not on PATH") || (!existsSync(`${nvim}fixture-health`) && "../vallow.nvim not found") }

const findings = parseReport(fixtureText("health-3.33.1.json")).findings

/** A scratch copy of fixture-health, so no test writes the original. */
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "vallow-fix-test-"))
  cpSync(`${nvim}fixture-health`, dir, { recursive: true, filter: (s) => !s.endsWith("/.fallow") })
  return dir
}

/** Every file's size and mtime, to show a run changed nothing. `.fallow` is fallow's own cache; every run, this one too, writes it. */
function listing(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      if (name === ".fallow") continue
      const p = join(d, name)
      const s = statSync(p)
      if (s.isDirectory()) walk(p)
      else out.push(`${p} ${s.size} ${s.mtimeMs}`)
    }
  }
  walk(dir)
  return out
}

test("fix plans: remove_export is planned and matches its finding", () => {
  const { plans, touched } = parseFixPlans(fixtureText("fix-dry-run-export-3.33.1.json"), findings)
  const useA = findings.find((f) => f.type === "dead-code" && f.symbol === "useA")
  assert.ok(useA)
  assert.deepEqual(plans, [{ type: "remove_export", at: { path: "src/b.ts", line: 7 }, name: "useA", status: "planned", findingId: useA.id }])
  assert.deepEqual(touched, ["src/b.ts"])
})

test("fix plans: without findings the plan has no findingId", () => {
  const { plans } = parseFixPlans(fixtureText("fix-dry-run-export-3.33.1.json"))
  assert.equal(plans[0]?.findingId, undefined)
})

test("fix plans: remove_dependency is named by package and touches package.json", () => {
  const { plans, touched } = parseFixPlans(fixtureText("fix-dry-run-dependency-3.33.1.json"))
  assert.deepEqual(plans[1], { type: "remove_dependency", at: { path: "package.json", line: 0 }, name: "left-pad", status: "planned" })
  assert.deepEqual(touched, ["src/b.ts", "package.json"])
})

test("fix plans: skipped fixes carry fallow's reason and touch nothing", () => {
  const { plans, touched } = parseFixPlans(fixtureText("fix-dry-run-skipped-3.33.1.json"))
  assert.deepEqual(
    plans.map((p) => [p.type, p.status, p.skipReason]),
    [
      ["remove_dependency", "skipped", "low_confidence_incomplete_analysis"],
      ["skipped", "skipped", "low_confidence_incomplete_analysis"],
    ],
  )
  assert.deepEqual(touched, [])
})

test("fix plans: add_ignore_exports lists the config file it creates", () => {
  const { plans, touched } = parseFixPlans(fixtureText("fix-dry-run-ignore-exports-3.33.1.json"))
  assert.equal(plans[1]?.type, "add_ignore_exports")
  assert.equal(plans[1]?.at.path, ".fallowrc.json")
  assert.deepEqual(touched, ["src/ui/motion/motion.ts", ".fallowrc.json"])
})

test("fix plans: fallow's error envelope throws", () => {
  assert.throws(() => parseFixPlans('{"error":true,"message":"bad root"}'), /fallow: bad root/)
})

test("fixPreview: export removal shows the edit and leaves the real tree alone", liveProject, async () => {
  const dir = scratch()
  try {
    const before = listing(dir)
    const preview = await fallowEngine().fixPreview(dir, { findings })
    assert.equal(preview.plans.length, 1)
    assert.equal(preview.plans[0]?.status, "planned")
    assert.ok(preview.plans[0]?.findingId)
    assert.equal(preview.files.length, 1)
    const edit = preview.files[0]
    assert.ok(edit)
    assert.equal(edit.path, "src/b.ts")
    assert.ok(edit.before.includes("export function useA(): string {"))
    assert.ok(edit.after.includes("\nfunction useA(): string {"))
    assert.equal(edit.after, edit.before.replace("export function useA", "function useA"))
    assert.deepEqual(listing(dir), before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("fixPreview: a fix in a linked file shows its edit and leaves the link's target alone", liveProject, async () => {
  const dir = scratch()
  try {
    const target = join(dir, "linked.txt")
    writeFileSync(target, "export const linkUsed = 1\nexport const linkDead = 2\n")
    symlinkSync("../linked.txt", join(dir, "src/linked.ts"))
    writeFileSync(join(dir, "src/index.ts"), `import { linkUsed } from "./linked"\nconsole.log(linkUsed)\n${readFileSync(join(dir, "src/index.ts"), "utf8")}`)
    const before = listing(dir)
    const preview = await fallowEngine().fixPreview(dir)
    assert.ok(preview.plans.some((p) => p.name === "linkDead" && p.status === "planned"))
    assert.match(preview.files.find((f) => f.path === "src/linked.ts")?.after ?? "", /^const linkDead = 2$/m)
    assert.deepEqual(listing(dir), before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("fixPreview: an unused dependency shows package.json without it", liveProject, async () => {
  const dir = scratch()
  try {
    const pkgPath = join(dir, "package.json")
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>
    writeFileSync(pkgPath, JSON.stringify({ ...pkg, dependencies: { "left-pad": "1.3.0" } }, null, 2) + "\n")
    const before = listing(dir)
    const preview = await fallowEngine().fixPreview(dir)
    assert.deepEqual(
      preview.plans.map((p) => [p.type, p.name, p.status]),
      [
        ["remove_export", "useA", "planned"],
        ["remove_dependency", "left-pad", "planned"],
      ],
    )
    const edit = preview.files.find((f) => f.path === "package.json")
    assert.ok(edit)
    assert.ok(edit.before.includes("left-pad"))
    assert.ok(!edit.after.includes("left-pad"))
    assert.deepEqual(listing(dir), before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("fixPreview: a project with nothing to fix gives no plans and no files", liveProject, async () => {
  const dir = scratch()
  try {
    writeFileSync(join(dir, "src/b.ts"), readFileSync(join(dir, "src/b.ts"), "utf8").replace("export function useA", "function useA"))
    const preview = await fallowEngine().fixPreview(dir)
    assert.deepEqual(preview, { plans: [], files: [] })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
