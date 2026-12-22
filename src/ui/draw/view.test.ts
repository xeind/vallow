// Snapshot tests of the whole screen, on combined-v3.json. Screens live in
// testdata/screens/; run with UPDATE_SNAPSHOTS=1 to rewrite them, then read
// the diff before you commit it.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { test } from "node:test"
import { createTestApp } from "tui"
import { createStore, type Store } from "../../core/store.ts"
import type { Engine, FlagFinding, RunResult } from "../../core/types.ts"
import { parseAudit } from "../../engines/audit.ts"
import { parseReport } from "../../engines/fallow.ts"
import { type AppDeps, themeControl, vallowApp } from "../app.ts"
import { initialView, threadNotes, type ViewState } from "../state.ts"
import { currentTheme, mix, nightingale, nightingaleTheme, setTheme } from "../theme/roles.ts"
import { ancestryIdle } from "./ancestry.ts"
import { shownPath } from "./chrome.ts"
import { alignedRows, wordChanges } from "./compare.ts"
import { truncatePath } from "./list.ts"
import { show } from "./model.ts"

const here = new URL(".", import.meta.url).pathname
// relative, so the header reads the same on every machine; tests run from the repo root
const ROOT = "src/ui/draw/testdata/project"
const report = (): RunResult => parseReport(readFileSync(`${here}../../engines/testdata/combined-v3.json`, "utf8"))
const T0 = 1_000_000

const idle: Engine = { name: "fallow", run: () => new Promise(() => {}) }

function setup(columns: number, rows: number, result: RunResult | null = report(), root = ROOT, extra: Partial<AppDeps> = {}) {
  const store: Store = createStore(root, "fallow")
  if (result) {
    store.dispatch({ type: "run-started", at: T0 })
    store.dispatch({ type: "run-finished", at: T0 + 41, result })
  }
  const clock = { ms: T0 + 1000 }
  // motion off: a screen shows each animation's end state, so snapshots do not depend on timing
  const v = vallowApp({ store, engine: idle, args: [], now: () => clock.ms, motion: "off", ...extra })
  const t = createTestApp({ ...v.options, columns, rows })
  v.attach({ redraw: () => t.frame.redraw(), stop: () => {} }, async (fn) => fn())
  t.settle()
  // commands run in a microtask (ux's dispatchKey): wait for them, then
  // for any ancestry the frame asked for, then draw
  const press = async (...keys: string[]) => {
    for (const k of keys) {
      t.press(k)
      await new Promise((r) => setImmediate(r))
      await ancestryIdle()
      t.settle()
    }
    await ancestryIdle()
    t.frame.redraw()
    t.settle()
  }
  return { store, t, press, clock, v }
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

test("80×24: the focused panel over the detail with stats and coloured code, status line", async () => {
  const { t, press } = setup(80, 24)
  await press()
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

const CLONE = "06b08d85" // PullQuoteCard.tsx:51 ↔ HeroSection.tsx:46 in combined-v3.json, the biggest clone

test("an agent's focus jumps the selection, flashes the row and says how to go back", async () => {
  const { store, t } = setup(80, 24, report(), ROOT, { motion: "on" })
  store.dispatch({ type: "focus", findingId: CLONE })
  await new Promise((r) => setImmediate(r))
  t.settle()
  const s = t.screen().join("\n")
  assert.ok(s.includes("agent moved focus"), "toast")
  assert.ok(s.includes(" b  back to my place "), "the way back leads the footer")
  // the list row, not the Detail heading that shows the same name
  assert.ok(t.find("├─ ") && t.find("└─ "), "the jump unfolds the clone")
  const row = t.find("▌1   ▾ PullQuoteCard.tsx:51")
  assert.ok(row, "the clone row is selected in the focused Dupes panel")
  const lit = t.cell(row.x + 7, row.y).bg
  t.advance(2000)
  assert.notEqual(t.cell(row.x + 7, row.y).bg, lit, "the highlight fades")
  assert.equal(t.cell(row.x + 7, row.y).bg, nightingale.selection.toLowerCase())
})

function withNoteAndMark(store: Store): void {
  store.dispatch({
    type: "note-added",
    note: { id: "n1", author: "agent", findingId: CLONE, body: "Both cards build the same quote block; extract a <Quote> component.", createdAt: new Date(T0 + 1000 - 5 * 60_000).toISOString() },
  })
  store.dispatch({ type: "mark-added", mark: { id: "m1", findingId: "47133868", tone: "warning", label: "check", createdAt: "" } })
}

test("200×60: notes badge the row and fill the notes column, a mark tints its row", async () => {
  const { store, t, press } = setup(200, 60)
  withNoteAndMark(store)
  await press("2")
  matchesScreen("agent-200x60", t.screen())
  const s = t.screen().join("\n")
  for (const want of ["◆1", "Comments  1", "◆ agent  5m ago", "│ Both cards build", " check "]) assert.ok(s.includes(want), `missing ${want}`)
  assert.ok(!s.includes(" Comments 1 "), "the detail leaves the thread to the column")
  // the marked clone (the Footer one, not selected) rests on a warning tint
  const span = t.find("Footer.astro:99 ↔")
  assert.ok(span)
  assert.notEqual(t.cell(span.x, span.y).bg, "default")
  await press("n")
  assert.ok(!t.screen().join("\n").includes("◆1"), "n hides agent notes and their badge")
})

test("120×40: panels beside the detail; the thread sits under the stats", async () => {
  const { store, t, press } = setup(120, 40)
  withNoteAndMark(store)
  await press("2")
  matchesScreen("agent-120x40", t.screen())
  const s = t.screen().join("\n")
  for (const want of ["1 Dead Code", "2 Dupes", "3 Health", "Comments 1", "◆ agent  5m ago"]) assert.ok(s.includes(want), `missing ${want}`)
})

test("complexity takes its colour from fallow's severity, not from the thresholds it passed", () => {
  const r = parseReport(readFileSync(`${here}../../engines/testdata/health-3.33.1.json`, "utf8"))
  const sev = Object.fromEntries(
    r.findings.flatMap((f) => (f.type === "complexity" ? [[f.symbol, show({ finding: f, at: f.at, depth: 0 }, new Map()).severity]] : [])),
  )
  // classify is critical; the three formatters pass "crap" but fallow rates them high
  assert.deepEqual(sev, { classify: 2, formatReportOne: 1, formatReportThree: 1, formatReportTwo: 1 })
})

// a copy of vallow.nvim's tests/fixture-health sources, which the audit report describes
const HEALTH = "src/ui/draw/testdata/health"

test("200×60 branch review: the header gives the verdict, introduced findings carry a +", async () => {
  const audit = parseAudit(readFileSync(`${here}../../engines/testdata/audit-3.33.1.json`, "utf8"))
  const { t, press } = setup(200, 60, audit, HEALTH)
  await press()
  matchesScreen("audit-200x60", t.screen())
  assert.ok(t.find("Some findings may be missing; fine for a first look."), "the warning says what it means")
  assert.match(t.screen()[0] ?? "", /vs b9ebb20~1 · ✗ fail · 7 introduced · listing introduced · 49 files/)
  const fail = t.find("✗ fail")
  assert.ok(fail)
  assert.equal(t.cell(fail.x, fail.y).fg, nightingale.bad.toLowerCase())
  assert.ok(t.find("+● classify"), "an introduced complex function")
})

test("in a branch review, findings the branch inherited draw dim once i shows them", async () => {
  const base = report()
  const added = base.findings.find((f) => f.type === "complexity")?.id ?? ""
  // 120 columns: the three panels side by side, so Health shows beside Dead Code
  const { t, press } = setup(120, 30, { ...base, audit: { base: "main", verdict: "warn", changedFiles: 3, introduced: [added] } })
  assert.match(t.screen()[0] ?? "", /vs main · ! warn · 1 introduced · listing introduced · 3 files/)
  assert.ok(t.find("nothing introduced here"), "Dead Code says why it is empty")
  await press("i")
  assert.ok(t.find("listing all"), "the header says the lists now hold every finding")
  const kept = t.find("ProjectGrid")
  const mine = t.find("+● updateEntry")
  assert.ok(kept && mine)
  assert.equal(t.cell(kept.x, kept.y).fg, nightingale.dim.toLowerCase())
  assert.notEqual(t.cell(mine.x + 2, mine.y).fg, nightingale.dim.toLowerCase())
})

test("a finding handed to pi shows a wave, then settles to ✓ and fades, or stays with ✗", () => {
  const before = report()
  const dead = before.findings[0]
  const hot = before.findings.find((f) => f.type === "complexity")
  assert.ok(dead && hot)
  const { store, t, clock } = setup(100, 24, report(), ROOT, { motion: "on" })
  store.dispatch({
    type: "delegated",
    delegation: { id: "d-1", findingIds: [dead.id, hot.id], agent: "pi", pane: null, startedAt: T0 + 1000 - 65_000 },
  })
  t.settle()
  assert.match(t.screen().join("\n"), /[⠀-⣿]{3} pi/, "a wave beside the agent while it works")

  // the agent's `vallow session rerun --delegation d-1`: a run, then the settle
  store.dispatch({ type: "run-started", at: T0 + 900 })
  store.dispatch({ type: "run-finished", at: T0 + 1000, result: { ...before, findings: before.findings.slice(1) } })
  store.dispatch({ type: "delegation-settled", id: "d-1", at: T0 + 1000 })
  t.settle()
  const s = t.screen().join("\n")
  assert.ok(s.includes("✓ @astrojs/mdx"), "the fixed finding leaves a ghost row")
  assert.ok(s.includes("fixed by pi · 1m 05s"))
  assert.ok(s.includes("✗ pi"), "the finding pi did not fix says so")
  clock.ms += 3000
  t.advance(3000)
  assert.ok(!t.screen().join("\n").includes("fixed by pi"), "the ghost fades out")
})

test("200×60: c compares two copies of a clone, the differing word picked out", async () => {
  const audit = parseAudit(readFileSync(`${here}../../engines/testdata/audit-3.33.1.json`, "utf8"))
  const { t, press } = setup(200, 60, audit, HEALTH)
  await press("2", "c", ".")
  matchesScreen("compare-200x60", t.screen())
  assert.ok(t.find("clone-one.ts:1 ↔ clone-two.ts:1 · 1 line differs"))
  // the name is the one word that differs, on the stronger tint and bold
  const one = t.find("formatReportOne")
  const two = t.find("formatReportTwo")
  assert.ok(one && two)
  assert.ok(t.cell(one.x, one.y).bold && t.cell(two.x, two.y).bold)
  const fn = t.find("1 export function")
  assert.ok(fn)
  assert.equal(t.cell(fn.x + 2, fn.y).bold, false, "the words that match stay plain")
})

test("wordChanges marks only the words that differ", () => {
  const w = wordChanges("export function formatReportOne(rows)", "export function formatReportTwo(rows)")
  assert.deepEqual(w, { left: [[16, 31]], right: [[16, 31]] })
})

test("40×12: one panel over the detail, a finding readable, ? help kept in the footer", async () => {
  const audit = parseAudit(readFileSync(`${here}../../engines/testdata/audit-3.33.1.json`, "utf8"))
  const { t, press } = setup(40, 12, audit, HEALTH)
  await press()
  matchesScreen("audit-40x12", t.screen())
  const s = t.screen().join("\n")
  for (const want of ["1 Dead 2 · 2 Dupes 1 · 3 Health 4", "useA", "Rule unused exports", "?  help"]) assert.ok(s.includes(want), `missing ${want}`)
})

test("help scrolls when it does not fit, and says there is more", async () => {
  const { t, press } = setup(40, 12)
  await press("?")
  assert.ok(t.find("j ↓ more"))
  const first = t.screen().join("\n")
  await press("j", "j", "j", "j", "j", "j", "j", "j")
  assert.notEqual(t.screen().join("\n"), first, "j scrolls the list")
  assert.ok(t.find("MOVE"))
})

// SGR mouse reports, as a terminal sends them: x and y count from 1
const sgr = (button: number, x: number, y: number, up = false) => `\x1b[<${button};${x + 1};${y + 1}${up ? "m" : "M"}`

test("mouse: a click selects a row, a second click opens it, the wheel moves the list under it", async () => {
  const audit = parseAudit(readFileSync(`${here}../../engines/testdata/audit-3.33.1.json`, "utf8"))
  const { t, press, v } = setup(120, 40, audit, HEALTH)
  const launched: string[] = []
  v.ctx.launch = async (l) => {
    launched.push(l.argv.join(" "))
    return undefined
  }
  const row = t.find("formatReportOne")
  assert.ok(row)
  t.click(row.x, row.y)
  await press()
  assert.equal(v.ctx.view.panel, "health", "a click in Health focuses it")
  assert.equal(v.ctx.view.panels.health.cursor, 1)
  assert.ok(t.find("src/clone-one.ts:1"), "the detail follows the click")
  t.click(row.x, row.y)
  await press()
  assert.equal(launched.length, 1, "a second click opens the finding")
  assert.match(launched[0] ?? "", /clone-one\.ts/)

  const dupes = t.find("2 Dupes")
  assert.ok(dupes)
  t.wheel(row.x, row.y, "down")
  await press()
  assert.equal(v.ctx.view.panels.health.cursor, 3, "the wheel moves Health by three rows, clamped")
})

test("audit 13: a click whose command fails says why, as a key does", async () => {
  const audit = parseAudit(readFileSync(`${here}../../engines/testdata/audit-3.33.1.json`, "utf8"))
  const { t, press, v } = setup(120, 40, audit, HEALTH)
  v.ctx.launch = async () => {
    throw new Error("no terminal")
  }
  const row = t.find("formatReportOne")
  assert.ok(row)
  t.click(row.x, row.y)
  await press()
  t.click(row.x, row.y)
  await press()
  assert.equal(v.ctx.view.toasts.at(-1)?.text, "finding.open: no terminal")
})

test("mouse: dragging the divider resizes the panels; in the stacked layout a tab focuses its panel", async () => {
  const { t, press } = setup(120, 40)
  // the divider is the panels' right border: column 59 at 120 columns
  assert.equal(t.cell(59, 1).text, "╮")
  t.input(sgr(0, 59, 10))
  t.input(sgr(32, 45, 10))
  t.input(sgr(0, 45, 10, true))
  await press()
  assert.equal(t.cell(44, 1).text, "╮", "the panels end where the drag let go")

  const narrow = setup(80, 24)
  const tab = narrow.t.find("3 Health")
  assert.ok(tab)
  narrow.t.click(tab.x, tab.y)
  await narrow.press()
  assert.ok(narrow.t.find("updateEntry"), "Health shows after its tab is clicked")
})

test(": opens the command palette over the screen; typing narrows it", async () => {
  const { t, press } = setup(120, 40)
  await press(":")
  assert.ok(t.find("Commands"), "the palette's title")
  assert.ok(t.find("commands"), "the mode badge says where keys go")
  await press("h", "e", "l", "p")
  assert.ok(t.find("› help"), "the query line")
  const row = t.find("help")
  assert.ok(row)
  await press("x", "x", "x", "x")
  assert.ok(t.find("no command matches"))
})

test("T previews a theme on j, the code preview recolours, and esc goes back", async () => {
  let redraws = 0
  const { t, press, v } = setup(120, 40, report(), ROOT, { themes: themeControl(() => redraws++) })
  try {
    const key = t.find('"@astrojs/mdx"')
    assert.ok(key)
    const before = t.cell(key.x + 1, key.y).fg
    assert.equal(t.cell(0, 30).bg, "default", "nightingale keeps the terminal's ground")
    await press("T")
    assert.ok(t.find("Theme"), "the picker's title")
    assert.ok(t.find("• nightingale"), "the theme it opened with is marked")
    await press("j")
    // loadTheme is async: wait for the theme, then draw
    for (let i = 0; i < 20 && currentTheme().name === "nightingale"; i++) await new Promise((r) => setTimeout(r, 10))
    await press()
    assert.notEqual(currentTheme().name, "nightingale")
    assert.ok(redraws > 0, "a loaded theme asks for a frame")
    const after = t.cell(key.x + 1, key.y).fg
    assert.notEqual(after, before, "the preview's tokens use the new theme's colours")
    // a theme that paints its ground leaves no cell on the terminal's own, the picker's included
    const bare: string[] = []
    for (let y = 0; y < 40; y++) for (let x = 0; x < 120; x++) if (t.cell(x, y).bg === "default") bare.push(`${x},${y}`)
    assert.deepEqual(bare.slice(0, 5), [], `${bare.length} cells show the terminal's ground`)
    await press("escape")
    for (let i = 0; i < 20 && currentTheme().name !== "nightingale"; i++) await new Promise((r) => setTimeout(r, 10))
    await press()
    assert.equal(v.ctx.view.overlay, undefined)
    assert.equal(t.cell(key.x + 1, key.y).fg, before)
  } finally {
    setTheme(nightingaleTheme)
  }
})

test("a clean project says so in the Detail pane, with the keys for what comes next", async () => {
  const { t, press } = setup(120, 30, { ...report(), findings: [] })
  await press()
  matchesScreen("clean-120x30", t.screen())
  assert.ok(t.find("✓ clean"))
  assert.ok(t.find(" r "), "refresh's key")
  assert.ok(t.find(" w "), "watch's key")
})

test("fallow missing names the install command", async () => {
  const { store, t, press } = setup(120, 30, null)
  store.dispatch({ type: "run-started", at: T0 })
  store.dispatch({ type: "run-failed", at: T0 + 5, error: "spawn fallow ENOENT" })
  await press()
  assert.ok(t.find("✗ fallow not found at fallow"))
  assert.ok(t.find("npm install -g fallow"))
  assert.ok(t.find("✗ fallow failed: the cause and the fix are in Detail"), "the list points to Detail")
})

test("the first-run hint puts the five keys that matter first in the footer", async () => {
  const { t, press } = setup(120, 30, report(), ROOT, { start: { ...initialView(), firstRunHint: true } })
  await press()
  const status = t.screen().at(-1) ?? ""
  const order = ["down", "open", "next panel", "filter", "help"].map((l) => status.indexOf(` ${l} `))
  assert.ok(order.every((i) => i >= 0), `all five show: ${status}`)
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in the hint's order")
})

test("a opens the action menu under the selected row, with its keys", async () => {
  const { t, press } = setup(120, 40)
  const row = t.find("▌1")
  assert.ok(row)
  await press("a")
  const suppress = t.find("suppress")
  assert.ok(suppress, "the menu lists suppress")
  assert.ok(suppress.y > row.y && suppress.y <= row.y + 3, `the menu sits under the row (row ${row.y}, menu ${suppress.y})`)
  assert.equal(t.cell(row.x + 4, row.y + 1).text, "╭", "its top edge is right under the row")
  await press("escape")
  assert.ok(!t.find("╭─────") || t.cell(row.x + 4, row.y + 1).text !== "╭", "esc closes it")
})

test("chips with 4-digit counts keep a space before the border", async () => {
  const base = report()
  const many = base.findings.flatMap((f) => Array.from({ length: 1200 }, (_, i) => ({ ...f, id: `${f.id}-${i}` })))
  // Health stacked alone over the detail: its chips overflow at some widths between 40 and 99
  const touching: string[] = []
  for (let w = 40; w < 100; w++) {
    const { t, press } = setup(w, 24, { ...base, findings: many })
    await press("3")
    touching.push(...t.screen().filter((l) => l.includes("…│")).map((l) => `${w}: ${l}`))
  }
  assert.deepEqual(touching, [])
})

test("narrow paths keep the file name: the directory goes first, then the stem's middle", () => {
  assert.equal(truncatePath("src/uses-unicode.ts", 16), "…uses-unicode.ts")
  assert.equal(truncatePath("src/ユーティリティ.ts", 14), "ユーティリ….ts")
  assert.equal(truncatePath("src/a/b/ProjectGrid.tsx", 18), "…/ProjectGrid.tsx")
})

test("compare matches lines by content, so copies at another indentation line up", () => {
  const a = ["function f() {", "  const x = 1", "  return x", "}"]
  const b = ["    function f() {", "      const x = 1", "      log(x)", "      return x", "    }"]
  const rows = alignedRows(a, b, 1, 10)
  assert.deepEqual(rows.map((r) => r.kind), ["same", "same", "right", "same", "same"])
  assert.equal(rows[0]?.right?.text, "    function f() {", "each side keeps its own text")
  assert.equal(rows[2]?.right?.line, 12)
})

test("an empty list on a degraded run does not claim success", async () => {
  const diagnostics = [{ code: "source-parse-degraded", message: "src/b.ts did not parse", path: "src/b.ts", degradesAnalysis: true }]
  const { t, press } = setup(120, 30, { ...report(), findings: [], diagnostics })
  await press()
  assert.ok(t.find("no findings · analysis incomplete"))
  assert.ok(!t.find("✓ no findings"))
})

test("the wheel over the preview stops at the file's first and last line, as the keys do", async () => {
  const { t, press, v } = setup(120, 40)
  const code = t.find("▌  58 ")
  assert.ok(code)
  for (let i = 0; i < 40; i++) t.input(sgr(64, code.x + 10, code.y))
  await press()
  const top = v.ctx.view.previewScroll
  assert.equal(top, 1 - 58, "up to line 1, no further")
  t.input(sgr(65, code.x + 10, code.y))
  await press()
  assert.equal(v.ctx.view.previewScroll, top + 3, "one notch down moves at once, with no debt to pay back")
})

test("in a branch review, chips, panel counts and tabs count what the list shows; i counts everything", async () => {
  const base = report()
  const added = base.findings.find((f) => f.type === "complexity")?.id ?? ""
  const { t, press } = setup(120, 30, { ...base, audit: { base: "main", verdict: "warn", changedFiles: 3, introduced: [added] } })
  await press()
  const s = t.screen().join("\n")
  assert.match(s, /1 Dead Code {2}0/, "Dead Code counts none introduced")
  assert.match(s, /3 Health {2}1/, "Health counts the one introduced")
  await press("i")
  assert.doesNotMatch(t.screen().join("\n"), /1 Dead Code {2}0/, "i counts the inherited ones too")
})

test("T keeps the theme the user picked even before it has loaded, and says when config.json sets one", async () => {
  const { press, v } = setup(120, 40, report(), ROOT, { themes: themeControl(() => {}) })
  try {
    await press("T")
    await press("j")
    const picked = v.ctx.themes?.names()[v.ctx.view.themePicker.index]
    assert.equal(v.ctx.themes?.current(), picked, "current() is the pick at once, not the theme still on screen")
  } finally {
    setTheme(nightingaleTheme)
  }
})

test("the theme picker's title names the theme config.json sets", async () => {
  const { t, press } = setup(120, 40, report(), ROOT, { themes: themeControl(() => {}, "nightingale") })
  await press("T")
  assert.ok(t.find("Theme · config.json sets nightingale"))
  await press("escape")
  setTheme(nightingaleTheme)
})

// ── wave 3: comments and the agent loop ──────────────────────────────────

const ago = (min: number) => new Date(T0 + 1000 - min * 60_000).toISOString()

/** Two threads on the clone (one answered, one resolved), and an open comment on `deadId` when given. */
function withThreads(store: Store, deadId: string): void {
  const add = (id: string, author: "user" | "agent", findingId: string, body: string, min: number, replyTo?: string) =>
    store.dispatch({ type: "note-added", note: { id, author, findingId, body, createdAt: ago(min), ...(replyTo ? { replyTo } : {}) } })
  add("c1", "user", CLONE, "Why do these two differ at all? Pick one.", 30)
  add("c2", "agent", CLONE, "HeroSection's copy adds an aria-label; I will keep that one.", 10, "c1")
  add("c3", "user", CLONE, "Rename the prop too.", 60)
  store.dispatch({ type: "note-resolved", noteId: "c3", at: ago(5) })
  if (deadId) add("c4", "user", deadId, "Is this really unused? The docs build imports it.", 2)
}

test("200×60: threads nest replies, a resolved one draws dim with ✓, rows show ✎N and ◆N, the status counts open comments", async () => {
  const { store, t, press } = setup(200, 60)
  const dead = store.get().result?.findings[0]?.id ?? ""
  withThreads(store, dead)
  await press("2")
  matchesScreen("comments-200x60", t.screen())
  const s = t.screen().join("\n")
  assert.ok(s.includes("✎ 2 open"), "the status line counts the open threads")
  assert.ok(s.includes("✎1 ◆1"), "the clone row: one open comment, one agent reply")
  assert.ok(s.includes("↳ ◆ agent"), "the reply sits under its comment")
  const resolved = t.find("✓ ✎ you")
  assert.ok(resolved, "the resolved thread")
  assert.equal(t.cell(resolved.x + 2, resolved.y).fg, nightingale.dim.toLowerCase(), "draws dim")
  await press("n")
  assert.ok(!t.screen().join("\n").includes("◆1"), "n hides the agent's replies, not the user's comments")
  assert.ok(t.screen().join("\n").includes("✎1"))
})

test("80×24: a thread with no room beside the code is named in one line, with its key", async () => {
  const { store, t, press } = setup(80, 24)
  withThreads(store, store.get().result?.findings[0]?.id ?? "")
  await press()
  matchesScreen("comments-80x24", t.screen())
  assert.ok(t.find("✎ 1 comment · t reads the thread"))
  assert.ok(t.find("▌  58 "), "the code keeps its place")
})

test("the composer opens over the bottom of the Detail pane, with the draft and where it goes", async () => {
  for (const [w, h] of [[200, 60], [80, 24]] as const) {
    const start = { ...initialView(), panel: "dupes" as const, overlay: "composer", composer: { findingId: CLONE, replyTo: "c2", text: "Good, but keep\nthe old name as an alias." } }
    const { store, t, press } = setup(w, h, report(), ROOT, { start: start as ViewState })
    withThreads(store, "")
    await press()
    matchesScreen(`composer-${w}x${h}`, t.screen())
    assert.ok(t.find("Reply to ◆ agent"))
    assert.ok(t.find("the old name as an alias.▏"), "the cursor after the last character")
    assert.ok(t.find("ctrl+s save"))
  }
})

test("A opens the picker with the user's agent panes and the open count, and enter sends there", async () => {
  const sent: { block: string; prompt: string }[] = []
  const agents = {
    list: async () => [{ block: "block:agy-1", agent: "agy", label: "agy · vallow-review" }],
    send: async (block: string, prompt: string) => void sent.push({ block, prompt }),
    prompt: () => "answer my comments",
  }
  const { store, t, press } = setup(120, 40, report(), ROOT, { agents })
  withThreads(store, store.get().result?.findings[0]?.id ?? "")
  await press("A")
  await press()
  matchesScreen("agents-120x40", t.screen())
  assert.ok(t.find("Send 2 open comments to"))
  assert.ok(t.find("agy · vallow-review"), "the pane the fake list found")
  assert.ok(t.find("copy prompt"))
  // A first send starts on copy prompt, never on a pane (review-3 D2); k picks the pane.
  await press("k")
  await press("enter")
  assert.deepEqual(sent, [{ block: "block:agy-1", prompt: "answer my comments" }])
})

test("A stays off without the session server's agents", async () => {
  const { store, t, press } = setup(120, 40)
  withThreads(store, store.get().result?.findings[0]?.id ?? "")
  await press("A")
  assert.ok(!t.find("Send 2 open comments to"))
})

test("thread mode marks the selected note and gives the thread the preview's room", async () => {
  const start = { ...initialView(), panel: "dupes" as const, thread: { findingId: CLONE, index: 2 } }
  const { store, t, press } = setup(120, 40, report(), ROOT, { start: start as ViewState })
  withThreads(store, "")
  await press()
  const reply = t.find("↳ ◆ agent")
  assert.ok(reply)
  assert.equal(t.cell(reply.x - 3, reply.y).text, "▌", "the selected reply carries the bar")
  assert.ok(!t.find("▌  51 "), "no code preview under the thread")
})

test("an agent reply toasts where it landed", async () => {
  const { store, t, press } = setup(120, 40)
  withThreads(store, "")
  await press()
  assert.ok(t.find("agent replied on PullQuoteCard.tsx:51"), t.screen().at(-1))
})

test("80×24 thread mode on the user's own reply: x delete shows, ? help makes room, esc says back", async () => {
  const start = { ...initialView(), panel: "dupes" as const, thread: { findingId: CLONE, index: 0 } }
  const { store, t, press, v } = setup(80, 24, report(), ROOT, { start })
  withThreads(store, "")
  store.dispatch({ type: "note-added", note: { id: "c5", author: "user", findingId: CLONE, body: "Fine.", createdAt: ago(1), replyTo: "c2" } })
  const mine = threadNotes(store.get(), v.ctx.view, CLONE).findIndex((n) => n.id === "c5")
  // without the reply's toast, which takes half the line while it shows
  v.ctx.setView({ ...v.ctx.view, toasts: [], thread: { findingId: CLONE, index: mine } })
  await press()
  const status = t.screen().at(-1) ?? ""
  assert.match(status, / x {2}delete /, status)
  assert.match(status, / esc {2}back$/, "esc keeps the first word of its label")
  assert.doesNotMatch(status, /\? {2}help/, "in a mode the app-wide ? goes first")
})

test("a fixed finding's threads stay reachable: a line in Detail, and thread mode shows them", async () => {
  const base = report()
  const dead = base.findings.find((f) => f.type === "dead-code")
  assert.ok(dead)
  const { store, t, press, v } = setup(120, 40, base)
  store.dispatch({ type: "note-added", note: { id: "q1", author: "user", findingId: dead.id, body: "Is this used by the docs?", createdAt: ago(9) } })
  store.dispatch({ type: "note-added", note: { id: "a1", author: "agent", findingId: dead.id, body: "No; I moved it to devDependencies.", createdAt: ago(3), replyTo: "q1" } })
  store.dispatch({ type: "note-resolved", noteId: "q1", at: ago(2) })
  await press()
  // the agent's fix: the next run no longer has it, and Dead Code is empty
  store.dispatch({ type: "run-started", at: T0 + 2000 })
  store.dispatch({ type: "run-finished", at: T0 + 2100, result: { ...base, findings: base.findings.filter((f) => f.id !== dead.id) } })
  await press()
  assert.ok(t.find("✓ 1 answered on fixed findings · t reads them"), t.screen().slice(10, 16).join("\n"))
  v.ctx.setView({ ...v.ctx.view, thread: { findingId: dead.id, index: 1 } })
  await press()
  matchesScreen("gone-thread-120x40", t.screen())
  assert.ok(t.find(" ✓ fixed  @astrojs/mdx"), "named as last seen")
  assert.ok(t.find("↳ ◆ agent"), "the agent's answer is there")
})

test("a reply from a named agent says its name in the thread and the toast; an unnamed one says agent", async () => {
  const { store, t, press } = setup(200, 60)
  store.dispatch({ type: "note-added", note: { id: "u1", author: "user", findingId: CLONE, body: "Which copy stays?", createdAt: ago(8) } })
  store.dispatch({ type: "note-added", note: { id: "g1", author: "agent", agentName: "agy", findingId: CLONE, body: "HeroSection's.", createdAt: ago(1), replyTo: "u1" } })
  await press("2")
  assert.ok(t.find("↳ ◆ agy"), "the thread names the agent")
  assert.ok(t.find("agy replied on PullQuoteCard.tsx:51"), t.screen().at(-1))
  store.dispatch({ type: "note-added", note: { id: "g2", author: "agent", findingId: CLONE, body: "Done.", createdAt: ago(0), replyTo: "u1" } })
  await press()
  assert.ok(t.find("↳ ◆ agent"), "no name: agent")
})

for (const degraded of [false, true]) {
  test(`answers on a finding that left a ${degraded ? "degraded" : "clean"} run: the status line names them under any selection`, async () => {
    const base = report()
    const dead = base.findings.find((f) => f.type === "dead-code")
    assert.ok(dead)
    const { store, t, press, v } = setup(120, 40, base)
    store.dispatch({ type: "note-added", note: { id: "q1", author: "user", findingId: dead.id, body: "Is this used by the docs?", createdAt: ago(9) } })
    store.dispatch({ type: "note-added", note: { id: "a1", author: "agent", agentName: "agy", findingId: dead.id, body: "No; moved it.", createdAt: ago(3), replyTo: "q1" } })
    store.dispatch({ type: "note-resolved", noteId: "q1", at: ago(2) })
    await press()
    const diagnostics = degraded ? [{ code: "node-modules-missing", message: "node_modules missing", degradesAnalysis: true }] : []
    store.dispatch({ type: "run-started", at: T0 + 2000 })
    store.dispatch({ type: "run-finished", at: T0 + 2100, result: { ...base, diagnostics, findings: base.findings.filter((f) => f.id !== dead.id) } })
    await press("2") // Dupes: a row is selected
    const status = t.screen().at(-1) ?? ""
    assert.match(status, /✓ 1 answered/, status)
    assert.equal(/may come back/.test(status), degraded, status)
    v.ctx.setView({ ...v.ctx.view, thread: { findingId: dead.id, index: 1 } })
    await press()
    assert.ok(t.find(degraded ? " ? missing  @astrojs/mdx" : " ✓ fixed  @astrojs/mdx"))
    assert.ok(t.find("╭─ package.json:58 "), "the box names the fixed finding's file, not the selected clone's")
    assert.ok(t.find("↳ ◆ agy"))
  })
}

test("in a mode, its keys keep their place and a long toast is cut first", async () => {
  const start = { ...initialView(), panel: "dupes" as const, thread: { findingId: CLONE, index: 0 } }
  const { store, t, press } = setup(120, 24, report(), ROOT, { start })
  withThreads(store, "")
  await press()
  const status = t.screen().at(-1) ?? ""
  for (const want of [" r  reply ", " R  ", " esc  back to the list ", " ?  help "]) assert.ok(status.includes(want), `${want} in ${status}`)
  assert.match(status, /agent replied on .*…$/, "the toast is cut to what is left")
})

test("a reply on a finding that already left the result names it and offers no ]n", async () => {
  const base = report()
  const dead = base.findings.find((f) => f.type === "dead-code")
  assert.ok(dead)
  const { store, t, press } = setup(120, 40, base)
  store.dispatch({ type: "note-added", note: { id: "q1", author: "user", findingId: dead.id, body: "Unused?", createdAt: ago(9) } })
  await press()
  // the agent fixes it and reruns, then replies
  store.dispatch({ type: "run-started", at: T0 + 2000 })
  store.dispatch({ type: "run-finished", at: T0 + 2100, result: { ...base, findings: base.findings.filter((f) => f.id !== dead.id) } })
  store.dispatch({ type: "note-added", note: { id: "a1", author: "agent", agentName: "agy", findingId: dead.id, body: "Removed.", createdAt: ago(0), replyTo: "q1" } })
  await press()
  const status = t.screen().at(-1) ?? ""
  assert.match(status, /agy replied on @astrojs\/mdx$/, status)
})

test("the : palette keeps its size while the query narrows the list", async () => {
  const { t, press } = setup(120, 40)
  await press(":")
  const box = () => {
    const top = t.find("╭─ Commands")
    assert.ok(top)
    const s = t.screen()
    const right = (s[top.y] ?? "").indexOf("╮", top.x)
    const bottom = s.findIndex((l, y) => y > top.y && l[top.x] === "╰")
    return [top.x, right, bottom]
  }
  const before = box()
  await press("q", "u", "i")
  assert.deepEqual(box(), before)
  await press("x", "x", "x")
  assert.deepEqual(box(), before, "the empty list too")
})

for (const [w, h] of [[80, 24], [60, 16], [40, 12]] as const) {
  test(`${w}×${h} thread mode: the thread replaces stats and code, and the footer keeps r, R, x and esc`, async () => {
    // index 1: the user's open comment, so x (delete own note) is enabled
    const start = { ...initialView(), panel: "dupes" as const, thread: { findingId: CLONE, index: 1 } }
    const { store, t, press } = setup(w, h, report(), ROOT, { start })
    withThreads(store, "")
    await press()
    const s = t.screen().join("\n")
    matchesScreen(`thread-${w}x${h}`, t.screen())
    assert.ok(s.includes("Why do these"), "the user's comment")
    if (h > 12) assert.ok(s.includes("↳ ◆ agent"), "the agent's answer")
    assert.ok(!s.includes("Tokens"), "no stats in thread mode")
    const status = t.screen().at(-1) ?? ""
    for (const key of [/ r /, / R /, / x /, / esc\b/]) assert.match(status, key)
    if (w >= 60) assert.match(status, / esc {2}back\b/)
    else assert.match(status, /r reply R resolve x esc back/, "at 40 columns the keys pack tight and keep most labels")
  })
}

test("the ignore overlay lists the scopes and draws the highlighted one's config edit as a diff", async () => {
  const before = '{\n  "entry": ["src/main.ts"]\n}'
  const after = '{\n  "entry": ["src/main.ts"],\n  "ignoreDependencies": ["@astrojs/mdx"]\n}'
  const ignorePicker = {
    findingId: "x",
    index: 1,
    loading: false,
    options: [
      { scope: "file" as const, summary: "ignore package.json", edit: { path: ".fallowrc.json", before: "", after: '{ "ignorePatterns": ["package.json"] }' } },
      { scope: "dependency" as const, summary: "ignore @astrojs/mdx", edit: { path: ".fallowrc.json", before, after } },
    ],
  }
  const { t, press } = setup(80, 24, report(), ROOT, { start: { ...initialView(), overlay: "ignore", ignorePicker } })
  await press()
  matchesScreen("ignore-80x24", t.screen())
  assert.ok(t.find("Ignore in the fallow config"))
  assert.ok(t.find("dependency  ignore @astrojs/mdx"))
  const add = t.find('+   "ignoreDependencies": ["@astrojs/mdx"]')
  assert.ok(add, "the added line")
  assert.equal(t.cell(add.x, add.y).bg, mix(nightingale.surface, nightingale.good, 0.25).toLowerCase(), "on a green tint")
  assert.ok(t.find('-   "entry": ["src/main.ts"]'), "the changed line, removed")
})

test("the fix overlay says it is working, then lists fallow's plans and the files they change", async () => {
  const fix = { findingId: "x", loading: true, plans: [], edits: [], others: 0 }
  const { t, press, v } = setup(80, 24, report(), ROOT, { start: { ...initialView(), overlay: "fix", fix } })
  await press()
  assert.ok(t.find("fallow plans the fix…"))
  const lines = Array.from({ length: 30 }, (_, i) => `const line${i} = ${i}`)
  const before = ["export function useA(): string {", "  return fromA();", "}", ...lines].join("\n")
  const plans = [{ type: "remove_export", at: { path: "src/b.ts", line: 1 }, name: "useA", status: "planned" as const }]
  v.ctx.setView({ ...v.ctx.view, fix: { ...fix, loading: false, plans, edits: [{ path: "src/b.ts", before, after: before.replace("export function", "function") }], others: 1 } })
  await press()
  matchesScreen("fix-80x24", t.screen())
  assert.ok(t.find("remove export useA"))
  assert.ok(t.find("also 1 more of fallow's fixes in this file"))
  assert.ok(t.find("- export function useA(): string {"))
  assert.ok(t.find("+ function useA(): string {"))
  assert.ok(t.find("⋯ 30 unchanged lines"), "the rest of the file folds")
})

test("in the list a toast leaves room for the first three keys and ?", async () => {
  const { store, t, press, v } = setup(80, 24)
  withThreads(store, store.get().result?.findings[0]?.id ?? "")
  await press()
  const status = t.screen().at(-1) ?? ""
  assert.ok(v.ctx.view.toasts.length > 0, "a toast is up")
  for (const want of [" ↵  open ", " t  comments ", " ?  help "]) assert.ok(status.includes(want), `${want} in ${status}`)
})

test("in a branch review, chips for groups with nothing introduced drop out; i brings them back", async () => {
  const base = report()
  const added = base.findings.find((f) => f.type === "complexity")
  assert.ok(added)
  const { t, press } = setup(120, 30, { ...base, audit: { base: "main", verdict: "warn", changedFiles: 3, introduced: [added.id] } })
  await press("3")
  const s = t.screen().join("\n")
  assert.doesNotMatch(s, /Hotspots 0/, "no 0 chip")
  assert.match(s, /Complex Functions 1/)
  await press("i")
  assert.match(t.screen().join("\n"), /Hotspots 2/, "i lists every finding, so every group shows")
})

test("the header shows /tmp for macOS's /private/tmp, so --root /tmp/x and cd /tmp/x read the same", () => {
  const macos = realpathSync("/tmp") === "/private/tmp"
  assert.equal(shownPath("/private/tmp/review/empty-dir"), macos ? "/tmp/review/empty-dir" : "/private/tmp/review/empty-dir")
  assert.equal(shownPath("/private/nowhere-vallow/x"), "/private/nowhere-vallow/x", "only a real link is shortened")
  assert.equal(shownPath(`${homedir()}/dev/x`), "~/dev/x")
})
