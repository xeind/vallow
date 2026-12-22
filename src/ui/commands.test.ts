import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { createTestApp } from "tui"
import { createStore } from "../core/store.ts"
import type { AuditSummary, Engine, Finding, RunResult } from "../core/types.ts"
import {
  bindCommands,
  commands,
  dispatchKey,
  followFocus,
  fuzzyScore,
  KEY_SEQUENCE_MS,
  footerHints,
  helpEntries,
  hintEntries,
  modeOf,
  paletteEntries,
  runEngine,
  type Command,
  type Ctx,
} from "./commands.ts"
import { loadState, statePath, updateState } from "../config/state.ts"
import { diffLaunch } from "./flows/diff.ts"
import { vallowApp } from "./app.ts"
import type { AgentPane as RealAgentPane } from "../session/panes.ts"
import { fallowEngine } from "../engines/fallow.ts"
import type { FixPlan, FixPreview } from "../engines/types.ts"
import { startView } from "./flows/remember.ts"
import { editorLaunch } from "./flows/editor.ts"
import { comparedCopies, initialView, rowsOf, selectedNote, selectedRow, type AgentPane, type ViewState } from "./state.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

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
  /** Commands a recording harness was asked to launch, with their cwd. */
  launches: Array<{ argv: string[]; takesTerminal: boolean; cwd: string }>
}

// Keys go through createTestApp's key reader into dispatchKey, as app.ts
// will send them; press waits for async commands (re-runs) to finish.
async function harness(
  options: { findings?: Finding[]; table?: readonly Command[]; audit?: AuditSummary; record?: boolean } = {},
): Promise<Harness> {
  const root = temporaryFolder("vallow-ux-")
  const file = Array.from({ length: 40 }, (_, i) => `  line ${i + 1}`).join("\n")
  for (const name of ["a.ts", "b.ts", "c.ts"]) writeFileSync(join(root, name), file)
  const findings = options.findings ?? fixture()
  const store = createStore(root, "fake")
  const h = { quits: 0, handOffs: 0, runs: 0, root } as Harness
  const engine: Engine = {
    name: "fake",
    run: async (): Promise<RunResult> => {
      h.runs++
      return { engineVersion: "1", elapsedMs: 1, findings, ...(options.audit ? { audit: options.audit } : {}) }
    },
  }
  const audit = options.audit ? { audit: options.audit } : {}
  store.dispatch({ type: "run-finished", at: Date.now(), result: { engineVersion: "1", elapsedMs: 1, findings, ...audit } })
  h.launches = []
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
    ...(options.record
      ? { launch: async (l, cwd) => void h.launches.push({ argv: [...l.argv], takesTerminal: l.takesTerminal, cwd }) }
      : {}),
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
  // app.interrupt (ctrl+c) shares app.quit's row.
  const expected = (ctx: Ctx) =>
    commands.filter((c) => c.modes.includes("normal") && c.enabled(ctx) && c.id !== "app.interrupt").map((c) => c.id)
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
  assert.deepEqual(chips().slice(0, 4), ["↵ open", "␣ expand", "c compare copies", "a actions"])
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
  assert.equal(h.ctx.view.undo.length, 1)
  await h.press("u")
  assert.equal(readFileSync(path, "utf8"), before)
  assert.equal(h.runs, 2)
  assert.equal(h.ctx.view.undo.length, 0)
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

const note = (id: string, findingId: string, author: "user" | "agent") => ({
  type: "note-added" as const,
  note: { id, findingId, author, body: "look", createdAt: "2026-12-20T00:00:00Z" },
})

test("agent focus moves the view; b returns to the user's place, filter included", async () => {
  const h = await harness()
  const stop = followFocus(h.ctx)
  await h.press("/")
  await h.type("ta")
  await h.press("enter", "j")
  assert.equal(selectedId(h), "delta")
  h.ctx.store.dispatch({ type: "focus", findingId: "small" })
  assert.equal(h.ctx.view.panel, "dupes")
  assert.equal(selectedId(h), "small")
  h.ctx.store.dispatch({ type: "focus", findingId: "flag" })
  assert.equal(selectedId(h), "flag")
  assert.deepEqual(footerHints(h.ctx)[0], { id: "focus.back", keys: ["b"], label: "back to my place", group: "Move" })
  await h.press("b")
  assert.equal(h.ctx.view.panel, "dead-code")
  assert.deepEqual(h.ctx.view.filter, { text: "ta", editing: false })
  assert.equal(selectedId(h), "delta", "b skips the agent's middle stop")
  assert.equal(h.ctx.view.beforeFocus, undefined)
  stop()
})

test("agent focus on a clone unfolds its copies; b folds it again", async () => {
  const h = await harness()
  followFocus(h.ctx)
  h.ctx.store.dispatch({ type: "focus", findingId: "big" })
  assert.deepEqual(h.ctx.view.expanded, ["big"])
  assert.equal(selectedId(h), "big")
  assert.equal(rowsOf(h.ctx.store.get(), h.ctx.view).length, 5)
  await h.press("b")
  assert.deepEqual(h.ctx.view.expanded, [])
})

test("agent focus keeps a filter that still shows the finding", async () => {
  const h = await harness()
  followFocus(h.ctx)
  await h.press("/")
  await h.type("a")
  await h.press("enter")
  h.ctx.store.dispatch({ type: "focus", findingId: "gamma" })
  assert.equal(h.ctx.view.filter.text, "a")
  assert.equal(selectedId(h), "gamma")
  h.ctx.store.dispatch({ type: "focus", findingId: "lonely" })
  assert.equal(h.ctx.view.filter.text, "", "lonely is in another group")
  assert.equal(selectedId(h), "lonely")
})

test("n toggles agent notes; ]n and [n jump across panels to noted findings", async () => {
  const h = await harness()
  h.ctx.store.dispatch(note("n1", "delta", "agent"))
  h.ctx.store.dispatch(note("n2", "big", "user"))
  h.ctx.store.dispatch(note("n3", "knot", "agent"))
  await h.press("]", "n")
  assert.equal(selectedId(h), "delta")
  assert.equal(h.ctx.view.agentNotesShown, true, "n after ] jumps and does not toggle")
  await h.press("]", "n")
  assert.equal(selectedId(h), "big")
  assert.equal(h.ctx.view.previewScroll, 0)
  await h.press("]", "n")
  assert.equal(selectedId(h), "knot")
  await h.press("]", "n")
  assert.equal(selectedId(h), "knot")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "no later note")
  await h.press("n")
  assert.equal(h.ctx.view.agentNotesShown, false)
  await h.press("[", "n")
  assert.equal(selectedId(h), "big", "hidden agent notes are skipped")
  await h.press("[", "n")
  assert.equal(selectedId(h), "big")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "no earlier note")
})

test("] alone still scrolls the preview, and a key after it runs on its own", async () => {
  const h = await harness()
  await h.press("]")
  assert.equal(h.ctx.view.previewScroll, 8)
  await h.press("j")
  assert.equal(cursor(h), 1)
  assert.equal(h.ctx.view.keyPrefix, undefined)
  await h.press("]", "n")
  assert.equal(h.ctx.view.agentNotesShown, false, "no notes: ]n is off, so ] does not wait and n toggles")
  assert.equal(selectedId(h), "beta")
})

test("help shows ]n and [n only when a noted finding exists", async () => {
  const h = await harness()
  const ids = () => helpEntries(h.ctx).map((e) => e.id)
  assert.ok(!ids().includes("note.next"))
  h.ctx.store.dispatch(note("n1", "alpha", "agent"))
  assert.deepEqual(helpEntries(h.ctx).find((e) => e.id === "note.next")?.keys, ["]n"])
})

const branch: AuditSummary = { base: "main", verdict: "fail", changedFiles: 2, introduced: ["beta", "small"] }

test("audit: the list starts with what the branch introduced; i shows inherited too", async () => {
  const h = await harness({ audit: branch })
  const ids = () => rowsOf(h.ctx.store.get(), h.ctx.view).map((r) => r.finding.id)
  assert.deepEqual(ids(), ["beta"])
  await h.press("i")
  assert.deepEqual(ids(), ["alpha", "beta", "gamma", "delta", "epsilon"])
  assert.equal(selectedId(h), "beta", "i keeps the cursor on the same finding")
  await h.press("G", "i")
  assert.equal(selectedId(h), "beta", "the cursor clamps onto what is left")
  await h.press("2")
  assert.deepEqual(ids(), ["small"])
})

test("review-2 S3b: after j j i the selected row is inside the scrolled window", async () => {
  // 30 exports in one group, the branch introduced the last three; listRows is 3.
  const findings = Array.from({ length: 30 }, (_, i) => dead(`e${i}`, "unused-export", "a.ts", i + 1))
  const h = await harness({ findings, audit: { ...branch, introduced: ["e27", "e28", "e29"] } })
  await h.press("j", "j", "i")
  assert.equal(selectedId(h), "e29")
  const { cursor, offset } = h.ctx.view.panels["dead-code"]
  assert.ok(offset <= cursor && cursor < offset + h.ctx.app.listRows(), `cursor ${cursor}, offset ${offset}`)
  await h.press("i")
  const back = h.ctx.view.panels["dead-code"]
  assert.equal(selectedId(h), "e29")
  assert.ok(back.offset <= back.cursor && back.cursor < back.offset + h.ctx.app.listRows(), `cursor ${back.cursor}, offset ${back.offset}`)
})

test("audit: an agent focusing an inherited finding turns introduced-only off", async () => {
  const h = await harness({ audit: branch })
  followFocus(h.ctx)
  h.ctx.store.dispatch({ type: "focus", findingId: "gamma" })
  assert.equal(selectedId(h), "gamma")
  assert.equal(h.ctx.view.introducedOnly, false)
})

test("i and d exist only in a branch review", async () => {
  const h = await harness()
  const ids = helpEntries(h.ctx).map((e) => e.id)
  assert.ok(!ids.includes("audit.introduced-only") && !ids.includes("finding.diff"))
  await h.press("i")
  assert.equal(rowsOf(h.ctx.store.get(), h.ctx.view).length, 5, "without an audit i does nothing")
  const a = await harness({ audit: branch })
  const auditIds = helpEntries(a.ctx).map((e) => e.id)
  assert.ok(auditIds.includes("audit.introduced-only") && auditIds.includes("finding.diff"))
})

test("d opens hunk in a Rex split beside Vallow, else git diff in the pager", async () => {
  const saved = process.env["REX_BLOCK"]
  process.env["REX_BLOCK"] = "block:test"
  try {
    const h = await harness({ audit: branch, record: true })
    const ran: string[][] = []
    let pane = 0
    h.ctx.runCommand = async (argv) => (ran.push(argv), argv[1] === "split" ? JSON.stringify({ block_ids: [`block:diff${++pane}`] }) : "")
    await h.press("d", "i", "j", "d")
    const split = (file: string) => [
      "rex", "split", "-b", "block:test", "--split=right", "-c", h.root, "--label", "vallow-diff", "--json",
      "--", "hunk", "diff", "main", "--", file,
    ]
    assert.deepEqual(ran, [split("a.ts"), ["rex", "block", "close", "block:diff1"], split("b.ts")])
    assert.deepEqual(h.launches, [], "inside Rex nothing takes the terminal")
  } finally {
    if (saved === undefined) delete process.env["REX_BLOCK"]
    else process.env["REX_BLOCK"] = saved
  }
  assert.deepEqual(diffLaunch({ PAGER: "less" }, "/p", "main", "src/a.ts"), {
    argv: ["sh", "-c", 'git --no-pager diff --color=always "$1" -- "$2" | less -R', "sh", "main", "src/a.ts"],
    takesTerminal: true,
  })
  assert.equal(diffLaunch({ PAGER: "bat" }, "/p", "main", "a.ts").argv[2], 'git --no-pager diff --color=always "$1" -- "$2" | bat')
})

test("p hands the selected finding to pi; P hands every listed one in one prompt", async () => {
  const h = await harness()
  const calls: string[][] = []
  let inRex = true
  h.ctx.delegate = async (ids) => (calls.push(ids), inRex ? { pane: "block:pi" } : { pane: null, prompt: `fix ${ids.join(" ")}` })
  await h.press("j", "p")
  assert.deepEqual(calls, [["beta"]])
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "pi is working on 1 finding")
  await h.press("2", "space", "P", "y")
  assert.deepEqual(calls[1], ["big", "small"], "a clone's location rows count once")
  await h.press("1", "/")
  await h.type("ta")
  await h.press("enter")
  inRex = false
  await h.press("P", "y")
  assert.deepEqual(calls[2], ["beta", "delta"], "P follows the filter")
  assert.deepEqual(h.copied(), ["fix beta delta"])
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "not in Rex: copied the prompt for 2 findings")
})

test("p and P skip findings pi is still working on, not settled ones", async () => {
  const h = await harness()
  const calls: string[][] = []
  h.ctx.delegate = async (ids) => (calls.push(ids), { pane: "block:pi" })
  const open = { id: "d-1", findingIds: ["alpha"], agent: "pi", pane: "block:pi", startedAt: 1 }
  h.ctx.store.dispatch({ type: "delegated", delegation: open })
  await h.press("p")
  assert.deepEqual(calls, [])
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "pi is already on it")
  await h.press("P")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "send 4 findings to a paid agent?", "the count leaves out alpha")
  await h.press("y")
  assert.deepEqual(calls, [["beta", "gamma", "delta", "epsilon"]])
  h.ctx.store.dispatch({ type: "delegation-settled", id: "d-1", at: 2 })
  await h.press("p")
  assert.deepEqual(calls[1], ["alpha"], "a settled delegation that left alpha in place can be retried")
})

test("audit 17: P asks before it sends; only y sends, and the footer keeps the count", async () => {
  const h = await harness()
  const calls: string[][] = []
  h.ctx.delegate = async (ids) => (calls.push(ids), { pane: "block:pi" })
  await h.press("P")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "send 5 findings to a paid agent?")
  assert.deepEqual(footerHints(h.ctx).map((e) => `${e.keys[0]} ${e.label}`), ["y send 5 to pi", "esc cancel"])
  await h.press("P", "enter", "p", "j")
  assert.deepEqual(calls, [], "no other key answers it")
  await h.press("escape")
  assert.equal(modeOf(h.ctx.view), "normal")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "nothing sent")
  await h.press("y")
  assert.deepEqual(calls, [], "y after a cancel sends nothing")
  await h.press("P", "y")
  assert.deepEqual(calls, [["alpha", "beta", "gamma", "delta", "epsilon"]])
  assert.equal(modeOf(h.ctx.view), "normal")
})

test("p and P are off until a delegate is wired", async () => {
  const h = await harness()
  assert.ok(!helpEntries(h.ctx).some((e) => e.id === "finding.delegate" || e.id === "list.delegate"))
  h.ctx.delegate = async () => ({ pane: "x" })
  assert.ok(helpEntries(h.ctx).some((e) => e.id === "finding.delegate"))
})

test("c compares two copies of a clone; . and , step through the pairs", async () => {
  const h = await harness()
  const pair = () => comparedCopies(h.ctx.store.get(), h.ctx.view)?.map((l) => l.path).join("↔")
  await h.press("2", "c")
  assert.equal(pair(), "a.ts↔b.ts")
  await h.press(".")
  assert.equal(pair(), "a.ts↔c.ts")
  await h.press(".", ".")
  assert.equal(pair(), "a.ts↔b.ts", "three copies make three pairs, then it wraps")
  await h.press(",")
  assert.equal(pair(), "b.ts↔c.ts")
  await h.press("j")
  assert.equal(selectedId(h), "small")
  assert.equal(pair(), undefined, "another clone shows its code")
  await h.press("c")
  assert.equal(pair(), "a.ts↔b.ts")
  assert.ok(!helpEntries(h.ctx).some((e) => e.id === "compare.next"), "two copies have one pair")
  await h.press("c")
  assert.equal(pair(), undefined)
  await h.press("1")
  assert.ok(!helpEntries(h.ctx).some((e) => e.id === "clone.compare"), "c is for clones only")
})

test("q saves the project's view; the next start comes back to it", async () => {
  const h = await harness()
  h.ctx.statePath = statePath({ VALLOW_STATE: temporaryFolder("vallow-state-") })
  await h.press("2", "space", "q")
  assert.equal(h.quits, 1)
  const back = startView(h.root, h.ctx.statePath)
  assert.equal(back.panel, "dupes")
  assert.deepEqual(back.expanded, ["big"])
})

test("the first-run hint shows five keys from the table, with user bindings", async () => {
  const { commands: table } = bindCommands(commands, { "finding.open": ["o"] })
  const h = await harness({ table })
  assert.deepEqual(
    hintEntries(h.ctx).map((e) => `${e.keys[0]} ${e.label}`),
    ["j down", "o open", "⇥ next panel", "/ filter", "? help"],
  )
})

test(": opens a fuzzy palette; enter runs the best match; q is text there", async () => {
  const h = await harness()
  await h.press(":")
  assert.equal(modeOf(h.ctx.view), "palette")
  await h.type("qfil")
  assert.equal(h.quits, 0)
  assert.equal(paletteEntries(h.ctx).length, 0, "no command matches qfil")
  await h.press("backspace", "backspace", "backspace", "backspace")
  await h.type("fltr")
  const top = paletteEntries(h.ctx)[0]
  assert.deepEqual([top?.id, top?.keys], ["filter.open", ["/"]], "each match shows its key")
  await h.press("enter")
  assert.equal(h.ctx.view.overlay, undefined)
  assert.equal(modeOf(h.ctx.view), "filter", "the command ran as if its key was pressed")
})

test("review-4 P17: the palette ranks prefixes and word starts first and drops letters spread over words", async () => {
  const h = await harness()
  const ids = async (query: string) => {
    h.ctx.setView({ ...h.ctx.view, overlay: "palette", palette: { query, index: 0 } })
    return paletteEntries(h.ctx).map((e) => e.id)
  }
  assert.deepEqual(await ids("sup"), ["finding.suppress"], "no scroll preview up, up, half page up or previous group")
  const pre = await ids("pre")
  assert.ok(pre.indexOf("group.previous") < pre.indexOf("preview.down"), "a label that starts with the query comes first")
  assert.ok(!pre.includes("run.rerun"), "refresh has no p-r-e start")
  assert.equal((await ids("sprev"))[0]?.startsWith("preview."), true, "pieces that start words: scroll preview")
  assert.deepEqual(fuzzyScore("sup", "scroll preview up"), 0)
  assert.ok(fuzzyScore("sup", "suppress") > fuzzyScore("press", "suppress"), "a prefix beats a run inside the word")
})

test(": down and up pick a match; escape closes without running", async () => {
  const h = await harness()
  await h.press(":")
  await h.type("panel")
  const ids = paletteEntries(h.ctx).map((e) => e.id)
  assert.ok(ids.length >= 2)
  await h.press("down")
  assert.equal(h.ctx.view.palette.index, 1)
  await h.press("up", "up")
  assert.equal(h.ctx.view.palette.index, ids.length - 1, "wraps")
  await h.press("escape")
  assert.equal(h.ctx.view.overlay, undefined)
  assert.equal(h.ctx.view.panel, "dead-code")
})

test(": lists only commands that would run, and runs one with no key", async () => {
  const { commands: table } = bindCommands(commands, { "panel.health": [] })
  const h = await harness({ table })
  await h.press(":")
  const ids = paletteEntries(h.ctx).map((e) => e.id)
  assert.ok(!ids.includes("suppress.undo"), "nothing to undo")
  assert.ok(!ids.includes("palette.open"))
  await h.type("health")
  assert.deepEqual(paletteEntries(h.ctx)[0]?.keys, [])
  await h.press("enter")
  assert.equal(h.ctx.view.panel, "health")
})

function fakeThemes(start: string) {
  let current = start
  const shown: string[] = []
  return {
    shown,
    themes: {
      names: () => ["terminal", "nightingale", "nord", "github-light"],
      current: () => current,
      set: (name: string) => {
        current = name
        shown.push(name)
      },
    },
  }
}

test("T previews each theme as the cursor moves; enter keeps it and remembers it", async () => {
  const h = await harness()
  const f = fakeThemes("nightingale")
  h.ctx.themes = f.themes
  h.ctx.statePath = statePath({ VALLOW_STATE: temporaryFolder("vallow-state-") })
  await h.press("T")
  assert.deepEqual(h.ctx.view.themePicker, { opened: "nightingale", index: 1 }, "the current theme is highlighted")
  await h.press("j", "j")
  assert.deepEqual(f.shown, ["nord", "github-light"])
  assert.equal(cursor(h), 0, "j moves the picker, not the list")
  await h.press("enter")
  assert.equal(h.ctx.view.overlay, undefined)
  assert.equal(loadState(h.ctx.statePath).theme, "github-light")
})

test("T then escape puts back the theme it opened with", async () => {
  const h = await harness()
  const f = fakeThemes("nightingale")
  h.ctx.themes = f.themes
  await h.press("T", "k", "k", "escape")
  assert.deepEqual(f.shown, ["terminal", "github-light", "nightingale"], "wraps, then restores")
  assert.equal(f.themes.current(), "nightingale")
})

test("T is off until look's themes are wired", async () => {
  const h = await harness()
  assert.ok(!helpEntries(h.ctx).some((e) => e.id === "theme.pick"))
})

test("review B2: help scrolls with j k g G and stops at the end", async () => {
  const h = await harness()
  h.ctx.app.helpMaxScroll = () => 6
  await h.press("?", "j", "j")
  assert.equal(h.ctx.view.helpScroll, 2)
  assert.equal(cursor(h), 0, "j scrolls help, not the list behind it")
  await h.press("G")
  assert.equal(h.ctx.view.helpScroll, 6)
  await h.press("j", "k")
  assert.equal(h.ctx.view.helpScroll, 5)
  await h.press("g")
  assert.equal(h.ctx.view.helpScroll, 0)
  await h.press("G", "escape", "?")
  assert.equal(h.ctx.view.helpScroll, 0, "help opens at the top")
})

test("review S5: compare keys sit in the footer while comparing three copies", async () => {
  const h = await harness()
  await h.press("2", "c")
  const ids = footerHints(h.ctx).map((e) => e.id)
  assert.deepEqual(ids.slice(0, 5), ["finding.open", "clone.fold", "clone.compare", "compare.next", "compare.previous"])
})

test("review P1: a suppress says how to undo it and is not called fixed", async () => {
  const h = await harness()
  let findings = fixture()
  h.ctx.engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 1, findings }) }
  findings = findings.slice(1)
  await h.press("s")
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /^suppressed a\.ts:2 · u undo · checked in \d+ms$/)
})

/** An engine whose runs end only when told to, so a test can act while one is going. */
function heldEngine(h: Harness, findings: () => Finding[] = fixture) {
  const open: Array<() => void> = []
  h.ctx.engine = {
    name: "fake",
    run: () => {
      h.runs++
      return new Promise((done) => open.push(() => done({ engineVersion: "1", elapsedMs: 1, findings: findings() })))
    },
  }
  const tick = () => new Promise((r) => setImmediate(r))
  return { finish: async () => (await tick(), open.shift()?.(), await tick()) }
}

test("an edit made during a run is checked by a run of its own, and still says how to undo it", async () => {
  const h = await harness()
  const engine = heldEngine(h)
  const rerun = h.press("r")
  const edit = h.press("a", "f", "enter")
  // fallow is asked for the config before the entry can be written
  while (h.ctx.view.ignorePicker.loading || h.ctx.view.overlay !== undefined) await new Promise((r) => setTimeout(r, 5))
  assert.equal(h.runs, 1)
  await engine.finish()
  assert.equal(h.runs, 2, "the first run may have read the project before the edit")
  await engine.finish()
  await Promise.all([rerun, edit])
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /^ignore export alpha .* · u undo · checked in \d+ms$/)
})

test("a second s in one file waits for the run and lands above its own line", async () => {
  const h = await harness()
  // the first comment pushes beta from line 3 to 4
  const engine = heldEngine(h, () => [dead("beta", "unused-export", "a.ts", 4)])
  const keys = [h.press("s"), h.press("j"), h.press("s")]
  await engine.finish()
  await engine.finish()
  await Promise.all(keys)
  const lines = readFileSync(join(h.root, "a.ts"), "utf8").split("\n")
  const comment = "  // fallow-ignore-next-line unused-export"
  assert.deepEqual(lines.slice(0, 5), ["  line 1", comment, "  line 2", comment, "  line 3"])
})

test("s twice on one finding writes one comment and says the finding is gone", async () => {
  const h = await harness()
  const engine = heldEngine(h, () => [dead("beta", "unused-export", "a.ts", 4)])
  const keys = [h.press("s"), h.press("s")]
  await engine.finish()
  await Promise.all(keys)
  assert.equal(readFileSync(join(h.root, "a.ts"), "utf8").split("fallow-ignore").length - 1, 1)
  assert.ok(h.ctx.view.toasts.some((t) => t.text === "suppress: the last run no longer reports this finding"))
})

test("s refuses a file saved after the report, until r reads it again", async () => {
  const h = await harness()
  const path = join(h.root, "a.ts")
  await new Promise((r) => setTimeout(r, 5))
  const edited = `// a new first line\n${readFileSync(path, "utf8")}`
  writeFileSync(path, edited)
  await h.press("s")
  assert.equal(readFileSync(path, "utf8"), edited)
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "suppress: the file changed since the report; run again first")
  await new Promise((r) => setTimeout(r, 5))
  await h.press("r", "s")
  assert.match(readFileSync(path, "utf8"), /fallow-ignore-next-line/)
})

test("two edits waiting for one run share the run after it", async () => {
  const h = await harness()
  const engine = heldEngine(h)
  const all = [h.press("r"), runEngine(h.ctx, "first edit"), runEngine(h.ctx, "second edit")]
  await engine.finish()
  assert.equal(h.runs, 2)
  await engine.finish()
  await Promise.all(all)
  assert.equal(h.runs, 2)
  assert.deepEqual(h.ctx.view.toasts.slice(-2).map((t) => t.text.split(" · ")[0]).sort(), ["first edit", "second edit"])
})

test("review-2 C2: a degraded run reports no fixes and says the analysis is incomplete", async () => {
  const h = await harness()
  const findings = fixture().slice(4)
  const diagnostics = [{ code: "source-parse-degraded", message: "a.ts did not parse", degradesAnalysis: true }]
  h.ctx.engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 1, findings, diagnostics }) }
  await h.press("r")
  const t = h.ctx.view.toasts.at(-1)
  assert.match(t?.text ?? "", /^refreshed in \d+ms · analysis incomplete$/)
  assert.equal(t?.tone, "info", "not success: nothing is known to be fixed")
})

test("review-2 P1: s and u record the suppression in the session, so a later r does not count it fixed", async () => {
  const h = await harness()
  let findings = fixture()
  h.ctx.engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 1, findings }) }
  findings = findings.slice(1)
  await h.press("s")
  assert.deepEqual(h.ctx.store.get().suppressed, ["alpha"])
  await h.press("r")
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /^refreshed in \d+ms$/, "alpha was suppressed, not fixed")
  findings = fixture()
  await h.press("u")
  assert.deepEqual(h.ctx.store.get().suppressed, [])
})

test("r counts only findings fixed since the last run, by id", async () => {
  const h = await harness()
  let findings = fixture()
  h.ctx.engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 1, findings }) }
  // One fixed, one new: the count stays the same, so a before/after count says nothing.
  findings = [...fixture().slice(1), dead("zeta", "unused-export", "c.ts", 4)]
  await h.press("r")
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", / · 1 fixed · 1 new$/)
  await h.press("r")
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /^refreshed in \d+ms$/, "alpha was counted on the run that fixed it")
})

test("review P5: a new filter query starts at its first match", async () => {
  const h = await harness()
  await h.press("G", "/")
  await h.type("ta")
  assert.equal(selectedId(h), "beta")
})

test("review P7: fixing a panel's last finding moves to the next panel with findings", async () => {
  const h = await harness()
  let findings = fixture()
  h.ctx.engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 1, findings }) }
  await h.press("l")
  assert.equal(selectedId(h), "lonely")
  findings = findings.filter((f) => f.type !== "dead-code")
  await h.press("r")
  assert.equal(h.ctx.view.panel, "dupes")
  assert.equal(selectedId(h), "big")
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

test("agy B1: keys typed in one burst after : or / go to the palette or filter, not to normal mode", async () => {
  const h = await harness({ record: true })
  h.ctx.delegate = async () => ({ pane: "block:x" })
  const before = readFileSync(join(h.root, "a.ts"), "utf8")
  await h.type(":dupes")
  assert.equal(h.ctx.view.overlay, "palette")
  assert.equal(h.ctx.view.palette.query, "dupes")
  await h.press("escape")
  await h.type("/quit")
  assert.equal(h.ctx.view.filter.text, "quit")
  assert.equal(readFileSync(join(h.root, "a.ts"), "utf8"), before, "s did not suppress")
  assert.deepEqual(h.ctx.store.get().delegations, [], "p started no agent")
  assert.equal(h.runs, 0)
  assert.equal(h.quits, 0)
})

test("agy S1: ctrl+c quits from every mode; q stays text in the filter and palette", async () => {
  for (const open of [["/"], [":"], ["a"], ["?"], ["T"], []]) {
    const h = await harness()
    h.ctx.themes = fakeThemes("nightingale").themes
    await h.press(...open)
    if (open[0] === "/" || open[0] === ":") {
      await h.press("q")
      assert.equal(h.quits, 0, `q types in ${open[0]}`)
    }
    await h.press("ctrl+c")
    assert.equal(h.quits, 1, `ctrl+c after ${open.join(" ") || "nothing"}`)
  }
})

test("agy S2: ] waits for its n only briefly, then n toggles agent notes again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const h = await harness()
  h.ctx.store.dispatch(note("n1", "gamma", "user"))
  await h.press("]")
  assert.equal(h.ctx.view.keyPrefix, "]")
  t.mock.timers.tick(KEY_SEQUENCE_MS)
  assert.equal(h.ctx.view.keyPrefix, undefined, "the ]… badge goes away")
  await h.press("n")
  assert.equal(h.ctx.view.agentNotesShown, false, "n hides agent notes, it does not jump")
  await h.press("]", "n")
  assert.equal(selectedId(h), "gamma", "] n in quick succession still jumps")
})

test("agy S3: enter keeps the highlighted theme even before it has loaded, and says when config pins one", async () => {
  const h = await harness()
  const f = fakeThemes("nightingale")
  // set() loads asynchronously: current() lags behind the picker.
  h.ctx.themes = { ...f.themes, set: () => {}, pinned: "nord" }
  h.ctx.statePath = statePath({ VALLOW_STATE: temporaryFolder("vallow-state-") })
  await h.press("T", "j", "j", "enter")
  assert.equal(loadState(h.ctx.statePath).theme, "github-light")
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /config\.json sets theme "nord"/)
})

test("a f lists the config entries that fit; enter writes one, counts it as suppressed, u restores the file", async () => {
  const h = await harness()
  const rc = join(h.root, ".fallowrc.json")
  await h.press("a", "f")
  assert.equal(h.ctx.view.overlay, "ignore")
  assert.deepEqual(h.ctx.view.ignorePicker.options.map((o) => o.scope), ["export", "file"], "an export is no dependency")
  assert.equal(h.ctx.view.ignorePicker.options[0]?.edit.before, "", "ui diffs a new file from nothing")
  await h.press("enter")
  assert.deepEqual(JSON.parse(readFileSync(rc, "utf8")), { ignoreExports: [{ file: "a.ts", exports: ["alpha"] }] })
  assert.deepEqual(h.ctx.store.get().suppressed, ["alpha"], "never counted as fixed")
  assert.equal(h.runs, 1)
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /^ignore export alpha in a\.ts \(\.fallowrc\.json\) · u undo · checked in \d+ms$/)
  await h.press("u")
  assert.ok(!existsSync(rc), "the config Vallow created is gone again")
  assert.deepEqual(h.ctx.store.get().suppressed, [])
})

test("ignore keeps an existing config's text and refuses to write over a change made meanwhile", async () => {
  const h = await harness()
  const rc = join(h.root, ".fallowrc.json")
  const before = '{\n  "ignoreFindings": []\n}\n'
  writeFileSync(rc, before)
  await h.press("a", "f", "j")
  assert.equal(h.ctx.view.ignorePicker.options[1]?.edit.before, before)
  writeFileSync(rc, "{}\n")
  await h.press("enter")
  assert.equal(readFileSync(rc, "utf8"), "{}\n")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "ignore: .fallowrc.json changed since; try again")
  assert.equal(h.runs, 0)
})

test("ignore in a project configured by fallow.toml writes nothing and says where the entry goes", async () => {
  const h = await harness()
  const toml = join(h.root, "fallow.toml")
  writeFileSync(toml, 'ignoreDependencies = ["a"]\n')
  await h.press("a", "f")
  assert.equal(h.ctx.view.overlay, undefined)
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "ignore: fallow reads fallow.toml here; add the entry there by hand")
  assert.equal(readFileSync(toml, "utf8"), 'ignoreDependencies = ["a"]\n')
  assert.ok(!existsSync(join(h.root, ".fallowrc.json")))
})

test("ignore is offered for dead code only, and says when the entry is already there", async () => {
  const h = await harness()
  await h.press("3", "a")
  assert.ok(!footerHints(h.ctx).some((e) => e.id === "menu.ignore"), "no config entry for a complex function")
  await h.press("escape", "1", "a", "f", "enter", "a", "f", "j", "enter")
  await h.press("a", "f")
  assert.equal(h.ctx.view.overlay, undefined)
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "ignore: already in .fallowrc.json")
})

function fakeFix(root: string, plans: FixPlan[], files: Record<string, string>): (fs: readonly Finding[]) => Promise<FixPreview> {
  return async () => ({
    plans,
    files: Object.entries(files).map(([path, after]) => ({ path, before: readFileSync(join(root, path), "utf8"), after })),
  })
}
const plan = (findingId: string, path: string, name: string): FixPlan => ({ findingId, type: "remove_export", at: { path, line: 1 }, name, status: "planned" })

test("review-4 P21: a x previews fallow's fix for this finding; enter writes its files, u takes them back", async () => {
  const h = await harness()
  const a = join(h.root, "a.ts")
  const before = readFileSync(a, "utf8")
  h.ctx.fixPreview = fakeFix(h.root, [plan("alpha", "a.ts", "alpha"), plan("beta", "a.ts", "beta"), plan("gamma", "b.ts", "gamma")], {
    "a.ts": "fixed a\n",
    "b.ts": "fixed b\n",
  })
  await h.press("a", "x")
  const fix = h.ctx.view.fix
  assert.equal(h.ctx.view.overlay, "fix")
  assert.deepEqual(fix.plans.map((p) => p.name), ["alpha"], "only this finding's fix")
  assert.deepEqual(fix.edits.map((e) => e.path), ["a.ts"], "b.ts is another finding's file")
  assert.equal(fix.others, 1, "beta's fix shares a.ts")
  await h.press("enter")
  assert.equal(readFileSync(a, "utf8"), "fixed a\n")
  assert.notEqual(readFileSync(join(h.root, "b.ts"), "utf8"), "fixed b\n")
  assert.match(h.ctx.view.toasts.at(-1)?.text ?? "", /^fallow fixed: remove export alpha and 1 more in the same file · u undo · checked in \d+ms$/)
  assert.deepEqual(h.ctx.store.get().suppressed, [], "a fix is not a suppression")
  await h.press("u")
  assert.equal(readFileSync(a, "utf8"), before)
})

test("review-4 P21: no fix, a file changed after the preview, or no preview wired: nothing is written", async () => {
  const h = await harness()
  const menu = () => footerHints(h.ctx).map((e) => e.id)
  await h.press("a")
  assert.ok(!menu().includes("menu.fix"), "x is off until ui wires fixPreview")
  await h.press("escape")
  h.ctx.fixPreview = async () => ({ plans: [{ findingId: "alpha", type: "skipped", at: { path: "a.ts", line: 0 }, status: "skipped", skipReason: "re-exported" }], files: [] })
  await h.press("a", "x")
  assert.equal(h.ctx.view.overlay, undefined)
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "fix: fallow has no fix for this finding (re-exported)")
  h.ctx.fixPreview = fakeFix(h.root, [plan("alpha", "a.ts", "alpha")], { "a.ts": "fixed\n" })
  await h.press("a", "x")
  writeFileSync(join(h.root, "a.ts"), "edited meanwhile\n")
  await h.press("enter")
  assert.equal(readFileSync(join(h.root, "a.ts"), "utf8"), "edited meanwhile\n")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "fix: a.ts changed since the preview; try again")
  assert.equal(h.runs, 0)
})

const hasFallow = spawnSync("fallow", ["--version"]).status === 0

test("review-4 P21 live: fallow's fix for useA on a fixture copy stops the finding; u brings it back", { skip: !hasFallow && "fallow not on PATH" }, async () => {
  const root = temporaryFolder("vallow-ux-fix-")
  cpSync(join(import.meta.dirname, "draw/testdata/health"), root, { recursive: true })
  try {
    const engine = fallowEngine()
    const first = await engine.run(root, { args: [] })
    const useA = first.findings.find((f) => f.type === "dead-code" && f.symbol === "useA")
    assert.ok(useA)
    const h = await harness({ findings: first.findings })
    h.ctx.store = createStore(root, "fallow")
    h.ctx.store.dispatch({ type: "run-finished", at: 0, result: first })
    h.ctx.engine = engine
    h.ctx.fixPreview = (fs) => engine.fixPreview(root, { findings: fs })
    const i = rowsOf(h.ctx.store.get(), h.ctx.view).findIndex((r) => r.finding.id === useA.id)
    await h.press(...Array<string>(i).fill("j"), "a", "x")
    assert.equal(h.ctx.view.fix.plans[0]?.name, "useA")
    await h.press("enter")
    assert.ok(!h.ctx.store.get().result?.findings.some((f) => f.id === useA.id), "fallow no longer reports useA")
    await h.press("u")
    assert.ok(h.ctx.store.get().result?.findings.some((f) => f.id === useA.id), "u brought it back")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// The comment loop (docs/v2/briefs/wave3-comments.md, parts 1 and 2).

test("m writes a multi-line comment; ctrl+s saves it as a user note on the finding", async () => {
  const h = await harness()
  await h.press("m")
  assert.equal(h.ctx.view.overlay, "composer")
  await h.type("drop it")
  await h.press("enter")
  await h.type("q and j are text here")
  await h.press("ctrl+s")
  assert.equal(h.ctx.view.overlay, undefined)
  assert.equal(h.quits, 0)
  const [n] = h.ctx.store.get().notes
  assert.match(n?.id ?? "", /^user-[0-9a-f]{8}$/)
  assert.deepEqual([n?.author, n?.findingId, n?.body], ["user", "alpha", "drop it\nq and j are text here"])
  assert.equal(cursor(h), 0, "j typed, it did not move the list")
})

test("esc closes the composer and keeps the draft per finding; an empty save writes nothing", async () => {
  const h = await harness()
  await h.press("m")
  await h.type("half a thought")
  await h.press("escape")
  assert.equal(h.ctx.view.overlay, undefined)
  await h.press("j", "m")
  assert.equal(h.ctx.view.composer?.text, "", "beta has no draft")
  await h.press("ctrl+s", "k", "m")
  assert.equal(h.ctx.view.composer?.text, "half a thought", "alpha's draft is back")
  await h.press("ctrl+s")
  assert.deepEqual(h.ctx.view.drafts, {}, "saving clears the draft")
  assert.equal(h.ctx.store.get().notes.length, 1)
})

test("audit 11: ctrl+c while writing keeps the draft for the next start", async () => {
  const h = await harness()
  const path = statePath({ VALLOW_STATE: temporaryFolder("vallow-state-") })
  h.ctx.statePath = path
  await h.press("m")
  await h.type("half a thought")
  await h.press("ctrl+c")
  assert.equal(h.quits, 1)
  assert.deepEqual(startView(h.root, path).drafts, { alpha: "half a thought" })
})

test("t walks a finding's threads: r replies to the note, R resolves the thread, x deletes your own note", async () => {
  const h = await harness()
  const at = (id: string, author: "user" | "agent", second: number) => ({
    ...note(id, "alpha", author).note,
    createdAt: `2026-12-21T00:00:0${second}Z`,
  })
  h.ctx.store.dispatch({ type: "note-added", note: at("user-1", "user", 1) })
  h.ctx.store.dispatch({ type: "note-added", note: { ...at("agent-2", "agent", 2), replyTo: "user-1" } })
  await h.press("t")
  assert.deepEqual(h.ctx.view.thread, { findingId: "alpha", index: 0 })
  await h.press("j")
  assert.equal(selectedNote(h.ctx.store.get(), h.ctx.view)?.id, "agent-2")
  assert.ok(!commands.find((c) => c.id === "thread.delete")?.enabled(h.ctx), "x leaves the agent's note alone")
  await h.press("r")
  await h.type("thanks")
  await h.press("ctrl+s")
  const reply = h.ctx.store.get().notes.find((n) => n.body === "thanks")
  assert.equal(reply?.replyTo, "agent-2")
  assert.equal(selectedNote(h.ctx.store.get(), h.ctx.view)?.id, reply?.id, "the cursor lands on the new reply")
  await h.press("R")
  assert.ok(h.ctx.store.get().notes.find((n) => n.id === "user-1")?.resolvedAt, "R resolves the root")
  assert.equal(footerHints(h.ctx).find((e) => e.id === "thread.resolve")?.label, "reopen")
  await h.press("R", "x")
  assert.equal(h.ctx.store.get().notes.find((n) => n.id === "user-1")?.resolvedAt, undefined)
  assert.ok(!h.ctx.store.get().notes.some((n) => n.body === "thanks"), "x deleted the reply")
  await h.press("escape")
  assert.equal(h.ctx.view.thread, undefined)
  await h.press("r")
  assert.equal(h.runs, 1, "outside a thread r refreshes")
})

test("review-3 D3: a row with a thread shows t in the footer, and R resolves and reopens it from the list", async () => {
  const h = await harness()
  const chips = () => footerHints(h.ctx).map((e) => `${e.keys[0]} ${e.label}`)
  assert.ok(!chips().includes("t comments"), "no thread, no chip")
  h.ctx.store.dispatch({ type: "note-added", note: { ...note("user-1", "alpha", "user").note, body: "Is this used?\nby docs" } })
  assert.deepEqual(chips().slice(0, 2), ["↵ open", "t comments"])
  await h.press("R")
  assert.ok(h.ctx.store.get().notes[0]?.resolvedAt, "resolved without entering the thread")
  assert.equal(h.ctx.view.thread, undefined)
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "resolved “Is this used?” · R reopens it")
  assert.equal(helpEntries(h.ctx).find((e) => e.id === "row.resolve")?.label, "reopen comment")
  await h.press("R")
  assert.equal(h.ctx.store.get().notes[0]?.resolvedAt, undefined)
  await h.press("j")
  assert.ok(!helpEntries(h.ctx).some((e) => e.id === "row.resolve"), "beta has no thread")
})

test("review-3 D3 at 80 columns: with the first-run hint on, t comments follows ↵ open in the drawn footer", async () => {
  const root = temporaryFolder("vallow-ux-")
  writeFileSync(join(root, "a.ts"), "export function alpha() {}\n")
  const store = createStore(root, "fake")
  store.dispatch({ type: "run-finished", at: 0, result: { engineVersion: "1", elapsedMs: 1, findings: [dead("alpha", "unused-export", "a.ts", 1)] } })
  store.dispatch(note("user-1", "alpha", "user"))
  const idle: Engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 1, findings: [] }) }
  const v = vallowApp({ store, engine: idle, args: [], now: () => 1000, motion: "off", start: { ...initialView(), firstRunHint: true } })
  const t = createTestApp({ ...v.options, columns: 80, rows: 24 })
  v.attach({ redraw: () => t.frame.redraw(), stop: () => {} }, async (fn) => fn())
  t.settle()
  const footer = t.screen().filter((l) => l.trim() !== "").at(-1) ?? ""
  assert.match(footer, /↵\s+open\s+t\s+comments/, footer)
})

const goneNote = (id: string, findingId: string, second: number) => ({
  type: "note-added" as const,
  note: { ...note(id, findingId, "user").note, createdAt: `2026-12-21T00:00:0${second}Z` },
})

for (const degraded of [false, true]) {
  test(`review-4 E1: t reads threads on fixed findings when the row has none (${degraded ? "degraded" : "clean"} result)`, async () => {
    const h = await harness()
    for (const a of [goneNote("user-1", "fixedA", 1), goneNote("user-2", "fixedB", 2), goneNote("user-3", "alpha", 3)]) h.ctx.store.dispatch(a)
    const diagnostics = degraded ? [{ code: "source-parse-degraded", message: "x", degradesAnalysis: true }] : []
    h.ctx.store.dispatch({ type: "run-finished", at: 1, result: { engineVersion: "1", elapsedMs: 1, findings: fixture(), diagnostics } })
    // alpha has its own thread: t is its comments, and the fixed ones wait in : without a second t in help
    assert.deepEqual(helpEntries(h.ctx).filter((e) => e.keys.includes("t")).map((e) => e.id), ["thread.open"])
    const v = h.ctx.view
    h.ctx.setView({ ...v, palette: { query: "fixed", index: 0 } })
    assert.equal(paletteEntries(h.ctx)[0]?.id, "gone.open")
    h.ctx.setView(v)
    await h.press("j", "t")
    assert.deepEqual(h.ctx.view.thread, { findingId: "fixedB", index: 0 }, "newest first")
    await h.press("j")
    assert.deepEqual(h.ctx.view.thread, { findingId: "fixedA", index: 0 }, "j steps on to the next fixed finding")
    await h.press("k")
    assert.deepEqual(h.ctx.view.thread, { findingId: "fixedB", index: 0 })
    await h.press("R")
    assert.ok(h.ctx.store.get().notes.find((n) => n.id === "user-2")?.resolvedAt, "R works there too")
  })
}

test("review-4 E1: t on an empty list opens the threads on fixed findings", async () => {
  const h = await harness({ findings: [] })
  h.ctx.store.dispatch(goneNote("user-1", "fixedA", 1))
  await h.press("t")
  assert.deepEqual(h.ctx.view.thread, { findingId: "fixedA", index: 0 })
})

test("review-4 E3: x on a comment with replies asks first; esc keeps it, y deletes, u brings it all back", async () => {
  const h = await harness()
  h.ctx.store.dispatch(goneNote("user-1", "alpha", 1))
  h.ctx.store.dispatch({ type: "note-added", note: { ...note("agent-2", "alpha", "agent").note, replyTo: "user-1", createdAt: "2026-12-21T00:00:02Z" } })
  h.ctx.store.dispatch({ type: "note-added", note: { ...note("user-3", "alpha", "user").note, replyTo: "agent-2", createdAt: "2026-12-21T00:00:03Z" } })
  const ids = () => h.ctx.store.get().notes.map((n) => n.id)
  await h.press("t", "x")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "delete this comment and its 2 replies? y delete · esc keep")
  assert.deepEqual(footerHints(h.ctx).map((e) => e.id), ["confirm.delete", "confirm.cancel"])
  await h.press("j")
  assert.deepEqual(ids(), ["user-1", "agent-2", "user-3"], "other keys do nothing while it asks")
  await h.press("escape")
  assert.equal(h.ctx.view.confirm, undefined)
  assert.ok(h.ctx.view.thread, "esc keeps the thread and stays in it")
  await h.press("x", "y")
  assert.deepEqual(ids(), [])
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "deleted with 2 replies · u undo")
  await h.press("u")
  assert.deepEqual(ids(), ["user-1", "agent-2", "user-3"], "u restores the comment and its replies")
  assert.equal(h.ctx.store.get().notes.find((n) => n.id === "user-3")?.replyTo, "agent-2")
})

test("a comment written after a delete keeps its own id when u restores the deleted one", async () => {
  const h = await harness()
  const write = async (body: string) => {
    await h.press("m")
    await h.type(body)
    await h.press("ctrl+s")
  }
  await write("first")
  await h.press("t", "x", "escape")
  await write("second")
  await h.press("u")
  const notes = h.ctx.store.get().notes
  assert.deepEqual(notes.map((n) => n.body).sort(), ["first", "second"])
  assert.equal(new Set(notes.map((n) => n.id)).size, 2, "each comment has its own id")
})

test("review-4 E3: x on a note without replies deletes at once, and u in the thread restores it", async () => {
  const h = await harness()
  h.ctx.store.dispatch(goneNote("user-1", "alpha", 1))
  h.ctx.store.dispatch(goneNote("user-2", "alpha", 2))
  await h.press("t", "j", "x")
  assert.deepEqual(h.ctx.store.get().notes.map((n) => n.id), ["user-1"])
  assert.ok(h.ctx.view.thread)
  assert.equal(footerHints(h.ctx).find((e) => e.id === "suppress.undo"), undefined, "u has no footer slot")
  assert.equal(helpEntries({ ...h.ctx, view: { ...h.ctx.view, thread: undefined } }).find((e) => e.id === "suppress.undo")?.label, "undo delete")
  await h.press("u")
  assert.deepEqual(h.ctx.store.get().notes.map((n) => n.id), ["user-1", "user-2"])
})

test("review-5 P22: when the first result leaves the focused panel empty, the view starts on the first panel with findings", async () => {
  const h = await harness()
  h.ctx.store = createStore(h.root, "fake")
  const stop = followFocus(h.ctx)
  h.ctx.store.dispatch({ type: "run-finished", at: 1, result: { engineVersion: "1", elapsedMs: 1, findings: [complexity("knot")] } })
  assert.equal(h.ctx.view.panel, "health", "Dead Code and Dupes are empty")
  await h.press("1")
  h.ctx.store.dispatch({ type: "run-finished", at: 2, result: { engineVersion: "1", elapsedMs: 1, findings: [complexity("knot")] } })
  assert.equal(h.ctx.view.panel, "dead-code", "a later run leaves the user's choice alone")
  stop()
})

test("review-6 P27: in a branch review the footer and the first-run hint offer i, named for what it shows next", async () => {
  const h = await harness({ audit: branch })
  const chips = () => footerHints(h.ctx).map((e) => `${e.keys[0]} ${e.label}`)
  assert.deepEqual(chips().slice(0, 2), ["↵ open", "i show all"])
  assert.deepEqual(hintEntries(h.ctx).map((e) => e.id).slice(0, 3), ["cursor.down", "finding.open", "audit.introduced-only"])
  await h.press("i")
  assert.ok(chips().includes("i introduced only"))
  const plain = await harness()
  assert.ok(!footerHints(plain.ctx).some((e) => e.id === "audit.introduced-only"), "no i outside a branch review")
  assert.ok(!hintEntries(plain.ctx).some((e) => e.id === "audit.introduced-only"))
})

test("thread mode is modal: list keys do not move the list behind it", async () => {
  const h = await harness()
  h.ctx.store.dispatch(note("user-1", "alpha", "user"))
  await h.press("t", "j", "2", "s")
  assert.equal(h.ctx.view.panel, "dead-code")
  assert.equal(cursor(h), 0)
  assert.equal(h.runs, 0, "s did not suppress")
})

function fakeAgents(panes: AgentPane[]) {
  const sent: Array<{ block: string; prompt: string }> = []
  return {
    sent,
    agents: {
      list: async () => panes,
      send: async (block: string, prompt: string) => void sent.push({ block, prompt }),
      prompt: (s: { notes: unknown[] }) => `answer ${s.notes.length} notes`,
    },
  }
}

test("A lists the agent panes, sends the prompt to the picked one and remembers it; A A sends there again", async () => {
  const h = await harness()
  const f = fakeAgents([
    { block: "block:pi", agent: "pi", label: "pi" },
    { block: "block:agy", agent: "agy", label: "agy: review" },
  ])
  h.ctx.agents = f.agents
  h.ctx.statePath = statePath({ VALLOW_STATE: temporaryFolder("vallow-state-") })
  assert.ok(!helpEntries(h.ctx).some((e) => e.id === "agents.open"), "nothing to send yet")
  h.ctx.store.dispatch(note("user-1", "alpha", "user"))
  await h.press("A")
  assert.deepEqual(h.ctx.view.agentPicker.entries.map((e) => e.kind), ["pane", "pane", "copy"])
  assert.equal(h.ctx.view.agentPicker.index, 2, "a first send starts on copy, not on a pane")
  await h.press("A")
  assert.equal(f.sent.length, 0, "a first A A sends nothing")
  await h.press("k", "enter")
  assert.deepEqual(f.sent, [{ block: "block:agy", prompt: "answer 1 notes" }])
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "sent 1 open comment to agy · agy: review")
  assert.equal(loadState(h.ctx.statePath).agentPanes?.[h.root], "block:agy")
  await h.press("A", "A")
  assert.equal(f.sent.at(-1)?.block, "block:agy", "the picker starts on the remembered pane")
})

test("review-3 D2, review-4 E2: this project's panes first, working only from the pane's reported state, a first send starts on new pi", async () => {
  const h = await harness()
  h.ctx.delegate = async () => ({ pane: "block:new" })
  h.ctx.agents = fakeAgents([
    { block: "block:1", agent: "pi", label: "v2-review", cwd: "/elsewhere" },
    { block: "block:2", agent: "pi", label: "pi", cwd: "/elsewhere", state: "working" },
    { block: "block:3", agent: "agy", label: "vallow", cwd: h.root },
  ]).agents
  h.ctx.store.dispatch(note("user-1", "alpha", "user"))
  await h.press("A")
  const p = h.ctx.view.agentPicker
  assert.deepEqual(p.entries.map((e) => [e.label, e.detail]), [
    ["vallow", "agy · this project"],
    ["v2-review", "pi"],
    ["pi", "pi · working"],
    ["new pi beside vallow", "new"],
    ["copy prompt", "copy"],
  ])
  assert.equal(p.entries[p.index]?.kind, "new-pi")
})

test("audit 10: a comment on a finding that is gone does not block a new pi; the toast counts it", async () => {
  const h = await harness()
  const calls: string[][] = []
  h.ctx.delegate = async (ids) => (calls.push(ids), { pane: "block:new" })
  h.ctx.agents = fakeAgents([]).agents
  h.ctx.store.dispatch(note("user-1", "gone", "user"))
  await h.press("A")
  const pick = async (kind: string) => {
    while (h.ctx.view.agentPicker.entries[h.ctx.view.agentPicker.index]?.kind !== kind) await h.press("j")
    await h.press("enter")
  }
  await pick("new-pi")
  assert.deepEqual(calls, [])
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "every open comment is on a finding that is gone")
  h.ctx.store.dispatch(note("user-2", "alpha", "user"))
  await h.press("A")
  await pick("new-pi")
  assert.deepEqual(calls, [["alpha"]])
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "pi is working on 1 finding · left out 1 gone")
})

test("review-3 D5: a pane with an unsent draft is marked, never sent to, and never the start", async () => {
  // agent-api's panes must fit ux's: a renamed field there fails tsc here.
  const real: RealAgentPane[] = [{ block: "b", agent: "agy", label: "agy", cwd: "/", input: "draft" }]
  const fits: AgentPane[] = real
  assert.equal(fits[0]?.input, "draft")
  const h = await harness()
  const f = fakeAgents([{ block: "block:agy", agent: "agy", label: "agy", input: "draft" }])
  h.ctx.agents = f.agents
  h.ctx.statePath = statePath({ VALLOW_STATE: temporaryFolder("vallow-state-") })
  updateState(h.ctx.statePath, (s) => ({ ...s, agentPanes: { [h.root]: "block:agy" } }))
  h.ctx.store.dispatch(note("user-1", "alpha", "user"))
  await h.press("A")
  assert.equal(h.ctx.view.agentPicker.entries[0]?.detail, "agy · unsent draft")
  assert.equal(h.ctx.view.agentPicker.entries[h.ctx.view.agentPicker.index]?.kind, "copy", "the remembered pane has a draft")
  await h.press("A", "k", "enter")
  assert.equal(f.sent.length, 0)
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "agy has an unsent draft: send or clear it there, then A")
})

test("A outside Rex offers to copy the prompt; a send that fails says so", async () => {
  const h = await harness()
  h.ctx.agents = fakeAgents([]).agents
  h.ctx.store.dispatch(note("user-1", "alpha", "user"))
  await h.press("A", "enter")
  assert.deepEqual(h.copied(), ["answer 1 notes"])
  h.ctx.agents = {
    ...fakeAgents([{ block: "block:gone", agent: "pi", label: "pi" }]).agents,
    send: async () => Promise.reject(new Error("no such block")),
  }
  await h.press("A", "k", "enter")
  assert.equal(h.ctx.view.toasts.at(-1)?.text, "send to pi: no such block")
  assert.equal(h.ctx.view.toasts.at(-1)?.tone, "error")
})

test("A does not send while the panes are still loading", async () => {
  const h = await harness()
  let release: (p: never[]) => void = () => {}
  h.ctx.agents = { list: () => new Promise((r) => (release = r)), send: async () => {}, prompt: () => "p" }
  h.ctx.store.dispatch(note("user-1", "alpha", "user"))
  const opened = commands.find((c) => c.id === "agents.open")?.run(h.ctx)
  assert.equal(h.ctx.view.agentPicker.loading, true)
  assert.ok(!commands.find((c) => c.id === "agents.send")?.enabled(h.ctx))
  release([])
  await opened
  assert.equal(h.ctx.view.agentPicker.loading, false)
})
