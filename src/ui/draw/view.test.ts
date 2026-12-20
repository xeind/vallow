// Snapshot tests of the whole screen, on combined-v3.json. Screens live in
// testdata/screens/; run with UPDATE_SNAPSHOTS=1 to rewrite them, then read
// the diff before you commit it.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { test } from "node:test"
import { createTestApp } from "tui"
import { createStore, type Store } from "../../core/store.ts"
import type { Engine, FlagFinding, RunResult } from "../../core/types.ts"
import { parseReport } from "../../engines/fallow.ts"
import { vallowApp } from "../app.ts"
import { nightingale } from "../theme/roles.ts"
import { show } from "./model.ts"

const here = new URL(".", import.meta.url).pathname
// relative, so the header reads the same on every machine; tests run from the repo root
const ROOT = "src/ui/draw/testdata/project"
const report = (): RunResult => parseReport(readFileSync(`${here}../../engines/testdata/combined-v3.json`, "utf8"))
const T0 = 1_000_000

const idle: Engine = { name: "fallow", run: () => new Promise(() => {}) }

function setup(columns: number, rows: number, result: RunResult | null = report()) {
  const store: Store = createStore(ROOT, "fallow")
  if (result) {
    store.dispatch({ type: "run-started", at: T0 })
    store.dispatch({ type: "run-finished", at: T0 + 41, result })
  }
  const v = vallowApp({ store, engine: idle, args: [], now: () => T0 + 1000 })
  const t = createTestApp({ ...v.options, columns, rows })
  v.attach({ redraw: () => t.frame.redraw(), stop: () => {} }, async (fn) => fn())
  t.settle()
  // commands run in a microtask (ux's dispatchKey): wait for them, then draw
  const press = async (...keys: string[]) => {
    for (const k of keys) {
      t.press(k)
      await new Promise((r) => setImmediate(r))
      t.settle()
    }
  }
  return { store, t, press }
}

function matchesScreen(name: string, screen: string[]): void {
  const path = `${here}testdata/screens/${name}.txt`
  const got = `${screen.join("\n")}\n`
  if (process.env["UPDATE_SNAPSHOTS"] || !existsSync(path)) {
    mkdirSync(`${here}testdata/screens`, { recursive: true })
    writeFileSync(path, got)
  }
  assert.equal(got, readFileSync(path, "utf8"), `screen ${name} changed; UPDATE_SNAPSHOTS=1 rewrites it`)
}

test("80×24: three area panels, detail with stats and coloured code, status line", () => {
  const { t } = setup(80, 24)
  matchesScreen("start-80x24", t.screen())
  const s = t.screen().join("\n")
  for (const want of ["1 Dead Code", "2 Dupes", "3 Health", "@astrojs/mdx", "package.json:58", "Rule", "↵  open"])
    assert.ok(s.includes(want), `missing ${want}`)
  // the hit line: the finding's line number in the accent colour
  const hit = t.find("▌  58 ")
  assert.ok(hit, "preview marks line 58")
  assert.equal(t.cell(hit.x + 3, hit.y).fg, nightingale.accent.toLowerCase())
  // the JSON key is coloured by the syntax theme, not left plain
  const key = t.find('"@astrojs/mdx"')
  assert.ok(key)
  const colours = new Set([...Array(3).keys()].map((i) => t.cell(key.x + i, key.y).fg))
  assert.ok(![...colours].includes("default"), `code is coloured: ${[...colours].join(",")}`)
})

test("200×60: Health focused on a complex function, Dupes unfolded", async () => {
  const { t, press } = setup(200, 60)
  await press("2", "space", "3")
  matchesScreen("health-200x60", t.screen())
  const s = t.screen().join("\n")
  for (const want of ["updateEntry", "Cyclomatic", "cognitive_crap", "export function updateEntry", "├─ ", "└─ ", "1 of 2"])
    assert.ok(s.includes(want), `missing ${want}`)
  // the focused panel's border takes its area colour; the others rest faint
  const health = t.find("3 Health")
  const dead = t.find("1 Dead Code")
  assert.ok(health && dead)
  assert.equal(t.cell(0, health.y).fg, nightingale.areaHealth.toLowerCase())
  assert.equal(t.cell(0, dead.y).fg, nightingale.faint.toLowerCase())
})

test("the help overlay lists the command table at 80×24", async () => {
  const { t, press } = setup(80, 24)
  await press("?")
  matchesScreen("help-80x24", t.screen())
  const s = t.screen().join("\n")
  for (const want of ["Keys", "PANELS", "next panel", "quit", "esc close"]) assert.ok(s.includes(want), `missing ${want}`)
  await press("escape")
  assert.ok(!t.screen().join("\n").includes("esc close"))
})

test("a run in progress shows the wave and the elapsed time, then the result", () => {
  const { store, t } = setup(80, 24, null)
  store.dispatch({ type: "run-started", at: T0 + 200 })
  t.settle()
  const head = t.screen()[0] ?? ""
  assert.match(head, /[⠀-⣿]{6} running fallow 800 ms/)
  assert.ok(t.screen().join("\n").includes("running fallow…"))
  store.dispatch({ type: "run-finished", at: T0 + 900, result: report() })
  t.settle()
  assert.match(t.screen()[0] ?? "", /✓ 8 findings · 700 ms/)
})

test("a re-run that fixes a finding counts up to “1 fixed” and then rests", () => {
  const { store, t } = setup(80, 24)
  const before = report()
  store.dispatch({ type: "run-started", at: T0 + 100 })
  store.dispatch({ type: "run-finished", at: T0 + 200, result: { ...before, findings: before.findings.slice(1) } })
  t.settle()
  t.advance(2000)
  assert.match(t.screen()[0] ?? "", /▲ 1 fixed/)
  assert.ok(t.screen().join("\n").includes("✓ no findings"), "Dead Code is empty after the fix")
})

test("a terminal under 40×12 says so instead of drawing panels", () => {
  const { t } = setup(30, 10)
  assert.ok(t.screen().join("\n").includes("terminal too small"))
})

test("a stale flag reads as its name and age", () => {
  const flag: FlagFinding = {
    id: "f1", engine: "fallow", rule: "feature-flag", type: "flag", at: { path: "src/flags.ts", line: 3 },
    name: "NEW_CHECKOUT", kind: "environment_variable", ageDays: 412, reasons: ["single-read-site"], sites: [], actions: [],
  }
  const s = show({ finding: flag, at: flag.at, depth: 0 }, new Map())
  assert.equal(s.title, "NEW_CHECKOUT")
  assert.equal(s.note, "412d")
  assert.deepEqual(s.stats.find(([k]) => k === "Reasons"), ["Reasons", "single read site"])
})
