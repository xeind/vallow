import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { createTestApp } from "tui"
import { createStore } from "../core/store.ts"
import type { Engine, Finding, RunResult } from "../core/types.ts"
import {
  bindCommands,
  commands,
  dispatchKey,
  footerHints,
  helpEntries,
  modeOf,
  type Command,
  type Ctx,
} from "./commands.ts"
import { editorLaunch } from "./flows/editor.ts"
import { initialView, rowsOf, selectedRow, type ViewState } from "./state.ts"

const suppressLine = (rule: string) => ({
  type: "suppress-line", autoFixable: false, description: "suppress", comment: `// fallow-ignore-next-line ${rule}`,
})
const dead = (id: string, rule: string, path: string, line: number): Finding => ({
  id, engine: "fake", rule, type: "dead-code", symbol: id, at: { path, line }, actions: [suppressLine(rule)],
})
const clone = (id: string, lines: number, paths: string[]): Finding => {
  const tokens = lines * 10
  const instances = paths.map((path) => ({ path, line: 2, endLine: 4 }))
  return {
    id, engine: "fake", rule: "duplicate-code", type: "clone", fingerprint: id, suggestedName: id,
    instances, at: { path: paths[0] ?? "", line: 2 }, lines, tokens, actions: [suppressLine("code-duplication")],
  }
}
const complexity = (id: string): Finding => ({
  id, engine: "fake", rule: "complexity", type: "complexity", symbol: id, at: { path: "c.ts", line: 1 },
  cyclomatic: 30, cognitive: 40, lineCount: 90, exceeded: "both",
})

function fixture(): Finding[] {
  return [
    dead("alpha", "unused-export", "a.ts", 2),
    dead("beta", "unused-export", "a.ts", 3),
    dead("gamma", "unused-export", "b.ts", 1),
    dead("delta", "unused-export", "b.ts", 2),
    dead("epsilon", "unused-export", "b.ts", 3),
    dead("lonely", "unused-file", "c.ts", 1),
    clone("small", 5, ["a.ts", "b.ts"]),
    clone("big", 20, ["a.ts", "b.ts", "c.ts"]),
    complexity("knot"),
    {
      id: "hot", engine: "fake", rule: "hotspot", type: "hotspot", at: { path: "c.ts", line: 1 },
      score: 80, commits: 40, complexityDensity: 1.2, fanIn: 3, trend: "rising",
    },
    {
      id: "flag", engine: "fake", rule: "feature-flag", type: "flag", at: { path: "b.ts", line: 5 },
      name: "NEW_CHECKOUT", kind: "environment_variable", reasons: ["single-read-site"], sites: [], actions: [],
    },
  ]
}

interface Harness {
  ctx: Ctx
  press(...shortcuts: string[]): Promise<void>
  type(text: string): Promise<void>
  copied(): string[]
  quits: number
  handOffs: number
  runs: number
  root: string
}

// Keys go through createTestApp's key reader into dispatchKey, as app.ts
// will send them; press waits for async commands (re-runs) to finish.
async function harness(options: { findings?: Finding[]; table?: readonly Command[] } = {}): Promise<Harness> {
  const root = mkdtempSync(join(tmpdir(), "vallow-ux-"))
  const file = Array.from({ length: 40 }, (_, i) => `  line ${i + 1}`).join("\n")
  for (const name of ["a.ts", "b.ts", "c.ts"]) writeFileSync(join(root, name), file)
  const findings = options.findings ?? fixture()
  const store = createStore(root, "fake")
  const h = { quits: 0, handOffs: 0, runs: 0, root } as Harness
  const engine: Engine = {
    name: "fake",
    run: async (): Promise<RunResult> => {
      h.runs++
      return { engineVersion: "1", elapsedMs: 1, findings }
    },
  }
  store.dispatch({ type: "run-finished", at: 0, result: { engineVersion: "1", elapsedMs: 1, findings } })
  let view: ViewState = initialView()
  let pending: Promise<void>[] = []
  const app = createTestApp({
    columns: 80,
    rows: 24,
    view: () => {},
    keys: (key) => {
      const r = dispatchKey(key, h.ctx)
      pending.push(r.done)
      return r.handled
    },
  })
  h.ctx = {
    store,
    get view() {
      return view
    },
    setView: (v) => (view = v),
    engine,
    app: {
      quit: () => h.quits++,
      copy: (text) => app.frame.copy(text),
      listRows: () => 3,
      handOff: async (fn) => {
        h.handOffs++
        fn()
      },
    },
    ...(options.table ? { commands: options.table } : {}),
  }
  const settle = async () => {
    while (pending.length) {
      const p = pending
      pending = []
      await Promise.all(p)
    }
  }
  h.press = async (...shortcuts) => {
    for (const s of shortcuts) {
      app.press(s)
      await settle()
    }
  }
  h.type = async (text) => {
    app.type(text)
    await settle()
  }
  h.copied = () => app.copied()
  return h
}

const cursor = (h: Harness) => h.ctx.view.panels[h.ctx.view.panel].cursor
const selectedId = (h: Harness) => selectedRow(h.ctx.store.get(), h.ctx.view)?.finding.id

test("1 2 3, tab and shift+tab focus panels; switching clears the filter", async () => {
  const h = await harness()
  await h.press("2")
  assert.equal(h.ctx.view.panel, "dupes")
  await h.press("3")
  assert.equal(h.ctx.view.panel, "health")
  await h.press("tab")
  assert.equal(h.ctx.view.panel, "dead-code")
  await h.press("shift+tab")
  assert.equal(h.ctx.view.panel, "health")
  await h.press("1", "/")
  await h.type("be")
  await h.press("enter", "2")
  assert.deepEqual(h.ctx.view.filter, { text: "", editing: false })
})

test("j k g G ctrl+d ctrl+u move the cursor and keep it in a 3-row list", async () => {
  const h = await harness()
  await h.press("j", "j", "j")
  assert.equal(cursor(h), 3)
  assert.equal(h.ctx.view.panels["dead-code"].offset, 1)
  await h.press("k")
  assert.equal(cursor(h), 2)
  await h.press("G")
  assert.equal(cursor(h), 4)
  assert.equal(selectedId(h), "epsilon")
  await h.press("g")
  assert.equal(cursor(h), 0, "g and G are different keys")
  assert.equal(h.ctx.view.panels["dead-code"].offset, 0)
  await h.press("ctrl+d")
  assert.equal(cursor(h), 1)
  await h.press("ctrl+u", "k")
  assert.equal(cursor(h), 0, "the cursor stops at the top")
})

test("h and l (and K, J) change group and reset the cursor", async () => {
  const h = await harness()
  await h.press("j", "l")
  assert.deepEqual(h.ctx.view.panels["dead-code"], { group: 1, cursor: 0, offset: 0 })
  assert.equal(selectedId(h), "lonely")
  await h.press("l")
  assert.equal(h.ctx.view.panels["dead-code"].group, 1, "the last group stays")
  await h.press("K")
  assert.equal(h.ctx.view.panels["dead-code"].group, 0)
  await h.press("J")
  assert.equal(h.ctx.view.panels["dead-code"].group, 1)
})

test("space folds a clone; collapsing from a location lands on its clone", async () => {
  const h = await harness()
  await h.press("2")
  assert.equal(selectedId(h), "big", "biggest clone first")
  assert.equal(rowsOf(h.ctx.store.get(), h.ctx.view).length, 2)
  await h.press("space")
  assert.equal(rowsOf(h.ctx.store.get(), h.ctx.view).length, 5)
  await h.press("j", "j")
  assert.equal(selectedRow(h.ctx.store.get(), h.ctx.view)?.at.path, "b.ts")
  await h.press("space")
  assert.equal(cursor(h), 0)
  assert.equal(rowsOf(h.ctx.store.get(), h.ctx.view).length, 2)
})

test("/ filters the focused panel; q types while editing; esc clears", async () => {
  const h = await harness()
  await h.press("/")
  await h.type("ta")
  assert.equal(h.quits, 0)
  assert.deepEqual(rowsOf(h.ctx.store.get(), h.ctx.view).map((r) => r.finding.id), ["beta", "delta"])
  await h.press("backspace")
  assert.equal(h.ctx.view.filter.text, "t")
  await h.type("aq")
  assert.equal(h.ctx.view.filter.text, "taq")
  assert.equal(h.quits, 0, "q is text inside the filter")
  await h.press("backspace", "enter")
  assert.deepEqual(h.ctx.view.filter, { text: "ta", editing: false })
  await h.press("escape")
  assert.equal(h.ctx.view.filter.text, "")
  assert.equal(rowsOf(h.ctx.store.get(), h.ctx.view).length, 5)
})

test("a opens the action menu; y copies path:line; another key only closes it", async () => {
  const h = await harness()
  await h.press("a")
  assert.equal(modeOf(h.ctx.view), "menu")
  await h.press("j")
  assert.equal(h.ctx.view.overlay, undefined)
  assert.equal(cursor(h), 0, "the key that closed the menu did not move")
  await h.press("a", "y")
  assert.deepEqual(h.copied(), ["a.ts:2"])
  assert.equal(h.ctx.view.overlay, undefined)
  await h.press("j", "y")
  assert.deepEqual(h.copied(), ["a.ts:2", "a.ts:3"])
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /copied a\.ts:3/)
})

test("? help is modal: keys behind it do nothing, esc closes, q quits", async () => {
  const h = await harness()
  await h.press("?")
  assert.equal(h.ctx.view.overlay, "help")
  await h.press("j", "2")
  assert.equal(cursor(h), 0)
  assert.equal(h.ctx.view.panel, "dead-code")
  await h.press("escape")
  assert.equal(h.ctx.view.overlay, undefined)
  await h.press("?", "q")
  assert.equal(h.quits, 1)
})

test("help lists exactly the enabled panel commands", async () => {
  const h = await harness({ findings: [] })
  const expected = (ctx: Ctx) =>
    commands.filter((c) => c.modes.includes("normal") && c.enabled(ctx)).map((c) => c.id)
  const empty = helpEntries(h.ctx).map((e) => e.id)
  assert.deepEqual(empty, expected(h.ctx))
  assert.ok(!empty.includes("finding.open"), "nothing to open in an empty panel")
  assert.ok(!empty.includes("suppress.undo"), "nothing to undo yet")

  const full = await harness()
  await full.press("?")
  const ids = helpEntries(full.ctx).map((e) => e.id)
  const behind: Ctx = { ...full.ctx, view: { ...full.ctx.view, overlay: undefined } }
  assert.deepEqual(ids, expected(behind))
  assert.ok(ids.includes("finding.open"))
  assert.ok(!ids.includes("help.close"), "help lists the panel commands, not its own")
})

test("footer hints follow the selection and the mode", async () => {
  const h = await harness()
  const chips = () => footerHints(h.ctx).map((e) => `${e.keys[0]} ${e.label}`)
  assert.deepEqual(chips(), ["↵ open", "a actions", "/ filter", "r refresh", "? help", "q quit"])
  await h.press("2")
  assert.deepEqual(chips().slice(0, 3), ["↵ open", "␣ expand", "a actions"])
  await h.press("space")
  assert.equal(chips()[1], "␣ collapse")
  await h.press("/")
  assert.deepEqual(chips(), ["↵ keep", "esc clear"])
})

test("s suppresses above the line and re-runs; u takes it out and re-runs", async () => {
  const h = await harness()
  const path = join(h.root, "a.ts")
  const before = readFileSync(path, "utf8")
  await h.press("s")
  const lines = readFileSync(path, "utf8").split("\n")
  assert.equal(lines[1], "  // fallow-ignore-next-line unused-export")
  assert.equal(lines[2], "  line 2")
  assert.equal(h.runs, 1)
  assert.equal(h.ctx.view.suppressed.length, 1)
  await h.press("u")
  assert.equal(readFileSync(path, "utf8"), before)
  assert.equal(h.runs, 2)
  assert.equal(h.ctx.view.suppressed.length, 0)
})

test("s on a hotspot says why it cannot be suppressed and writes nothing", async () => {
  const h = await harness()
  const before = readFileSync(join(h.root, "c.ts"), "utf8")
  await h.press("3", "l", "s")
  assert.equal(selectedId(h), "hot")
  assert.equal(h.runs, 0)
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "suppress: fallow offers no suppression for this finding")
  assert.equal(readFileSync(join(h.root, "c.ts"), "utf8"), before)
})

test("s on a clone location suppresses that copy's file", async () => {
  const h = await harness()
  await h.press("2", "space", "j", "j", "s")
  const lines = readFileSync(join(h.root, "b.ts"), "utf8").split("\n")
  assert.equal(lines[1], "  // fallow-ignore-next-line code-duplication")
  assert.equal(readFileSync(join(h.root, "a.ts"), "utf8").includes("fallow-ignore"), false)
})

test("flags show in Health as Stale Flags, and the filter finds them by name", async () => {
  const h = await harness()
  await h.press("3", "l", "l")
  assert.equal(selectedId(h), "flag")
  await h.press("/")
  await h.type("checkout")
  assert.deepEqual(rowsOf(h.ctx.store.get(), h.ctx.view).map((r) => r.finding.id), ["flag"])
})

test("enter hands the terminal to $EDITOR, then re-runs the engine", async () => {
  const saved = process.env["EDITOR"]
  process.env["EDITOR"] = "true"
  try {
    const h = await harness()
    await h.press("enter")
    assert.equal(h.handOffs, 1)
    assert.equal(h.runs, 1)
    assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /^refreshed in/)
  } finally {
    if (saved === undefined) delete process.env["EDITOR"]
    else process.env["EDITOR"] = saved
  }
})

test("editorLaunch: terminal editors take +line, GUI editors path:line", () => {
  assert.deepEqual(editorLaunch("nvim", "/p/a.ts", 7), { argv: ["nvim", "+7", "/p/a.ts"], takesTerminal: true })
  assert.deepEqual(editorLaunch("code --wait", "/p/a.ts", 7), {
    argv: ["code", "--wait", "-g", "/p/a.ts:7"],
    takesTerminal: false,
  })
  assert.deepEqual(editorLaunch("/usr/bin/zed", "/p/a.ts", 0), { argv: ["/usr/bin/zed", "/p/a.ts:1"], takesTerminal: false })
})

test("[ and ] scroll the preview, clamped to the file", async () => {
  const h = await harness()
  await h.press("[")
  assert.equal(h.ctx.view.previewScroll, -1, "line 2 can scroll up one line")
  for (let i = 0; i < 10; i++) await h.press("]")
  assert.equal(h.ctx.view.previewScroll, 38, "40-line file, selected line 2")
  await h.press("j")
  assert.equal(h.ctx.view.previewScroll, 0, "moving resets the preview")
})

test("r re-runs and reports fixed findings; r is off while a run is going", async () => {
  const h = await harness()
  let findings = fixture()
  h.ctx.engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 1, findings }) }
  findings = findings.slice(2)
  await h.press("r")
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", / · 2 fixed$/)
  h.ctx.store.dispatch({ type: "run-started", at: 1 })
  assert.ok(!commands.find((c) => c.id === "run.rerun")?.enabled(h.ctx))
})

test("w watches the root and re-runs after a change settles", async () => {
  const h = await harness()
  await h.press("w")
  assert.equal(h.ctx.view.watching, true)
  await new Promise((r) => setTimeout(r, 100))
  writeFileSync(join(h.root, "a.ts"), "changed\n")
  await new Promise((r) => setTimeout(r, 800))
  assert.ok(h.runs >= 1, `runs: ${h.runs}`)
  await h.press("w")
  assert.equal(h.ctx.view.watching, false)
  const runs = h.runs
  writeFileSync(join(h.root, "b.ts"), "changed\n")
  await new Promise((r) => setTimeout(r, 600))
  assert.equal(h.runs, runs, "no runs after watch stops")
})

test("w: a change saved during a run gets one more run after it", async () => {
  const h = await harness()
  let finish: () => void = () => {}
  let runs = 0
  h.ctx.engine = {
    name: "fake",
    run: () => {
      runs++
      return new Promise((resolve) => (finish = () => resolve({ engineVersion: "1", elapsedMs: 1, findings: [] })))
    },
  }
  await h.press("w")
  await new Promise((r) => setTimeout(r, 100))
  writeFileSync(join(h.root, "a.ts"), "one\n")
  await new Promise((r) => setTimeout(r, 600))
  assert.equal(runs, 1)
  writeFileSync(join(h.root, "a.ts"), "two\n")
  await new Promise((r) => setTimeout(r, 600))
  writeFileSync(join(h.root, "b.ts"), "three\n")
  await new Promise((r) => setTimeout(r, 600))
  assert.equal(runs, 1, "no second engine start while one runs")
  finish()
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(runs, 2, "both changes during the run make one more run")
  finish()
  await h.press("q")
  assert.equal(h.ctx.view.watching, false, "quit stops watching")
})

test("user keybindings replace a command's keys and take them from defaults", async () => {
  const { commands: table, issues } = bindCommands(commands, {
    "app.quit": ["x"],
    "finding.copy": ["j"],
    "cursor.up": ["j"],
    "no.such": ["z"],
  })
  assert.deepEqual(issues, [
    { id: "cursor.up", message: '"j" is already bound to finding.copy' },
    { id: "no.such", message: 'unknown command id "no.such"' },
  ])
  const h = await harness({ table })
  await h.press("q")
  assert.equal(h.quits, 0)
  await h.press("x")
  assert.equal(h.quits, 1)
  await h.press("j")
  assert.deepEqual(h.copied(), ["a.ts:2"], "j copies now")
  await h.press("down")
  assert.equal(cursor(h), 1, "down still moves")
  assert.ok(helpEntries(h.ctx).find((e) => e.id === "app.quit")?.keys.includes("x"))
})
