import assert from "node:assert/strict"
import { cpSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { createTestApp } from "tui"
import { createAgent } from "tui/agent"
import { createStore } from "../core/store.ts"
import type { Engine, RunResult } from "../core/types.ts"
import { parseReport } from "../engines/fallow.ts"
import { vallowApp } from "../ui/app.ts"
import { bindCommands, commands, type Command, modeOf, typesText } from "../ui/commands.ts"
import { agentPolicy } from "./agent.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

const here = new URL(".", import.meta.url).pathname
const report = (): RunResult => parseReport(readFileSync(`${here}../engines/testdata/combined-v3.json`, "utf8"))

/** Every file under dir with its contents, to prove a refused step wrote nothing. */
function contents(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of readdirSync(dir, { recursive: true }) as string[]) {
    const path = join(dir, name)
    if (statSync(path).isFile()) out[name] = readFileSync(path, "utf8")
  }
  return out
}

function setup(table: readonly Command[] = commands) {
  const root = temporaryFolder("vallow-agent-")
  cpSync(`${here}../ui/draw/testdata/project`, root, { recursive: true })
  const store = createStore(root, "fallow")
  store.dispatch({ type: "run-started", at: 0 })
  store.dispatch({ type: "run-finished", at: 41, result: report() })
  const outside: string[] = []
  const engine: Engine = {
    name: "fallow",
    run: async () => {
      outside.push("engine run")
      return report()
    },
  }
  const v = vallowApp({ store, engine, args: [], commands: table, now: () => 1000 })
  const app = createTestApp({ ...v.options, columns: 120, rows: 40 })
  v.attach({ redraw: () => app.frame.redraw(), stop: () => outside.push("quit") }, async () => {
    outside.push("editor")
  })
  app.settle()
  const agent = createAgent(app, { allow: agentPolicy(table, () => typesText(modeOf(v.ctx.view))) })
  // Commands run in a microtask: let them finish, then draw.
  const act = async (action: string, args: string[], ref = "") => {
    const result = agent.act({ steps: [{ ref, action, args }] })
    await new Promise((r) => setImmediate(r))
    app.settle()
    return result
  }
  return { root, store, app, agent, outside, act, view: () => v.ctx.view }
}

test("a snapshot is the screen the user sees", () => {
  const { app, agent } = setup()
  const snap = agent.snapshot()
  assert.deepEqual(snap.components, [])
  assert.deepEqual(snap.screen, app.screen())
  assert.ok(snap.screen.join("\n").includes("Dead Code"))
})

test("view keys move the cursor and switch panels", async () => {
  const { act, view, store } = setup()
  assert.equal((await act("press", ["2"])).ok, true)
  assert.equal(view().panel, "dupes")
  assert.equal((await act("press", ["j"])).ok, true)
  assert.equal(view().panels.dupes.cursor, 1)
  assert.equal((await act("press", ["?"])).ok, true)
  assert.equal(view().overlay, "help")
  assert.equal((await act("press", ["escape"])).ok, true)
  assert.equal(view().overlay, undefined)
  assert.equal(store.get().focus, undefined)
})

test("keys that write files, take the terminal, copy, re-run or quit are refused and run nothing", async () => {
  const { root, store, app, act, outside, view } = setup()
  const files = contents(root)
  const viewJson = () => JSON.stringify(view())
  const before = { screen: app.screen(), session: store.get(), view: viewJson() }
  for (const key of ["enter", "o", "s", "u", "y", "q", "ctrl+c", "r", "w"]) {
    const result = await act("press", [key])
    assert.equal(result.ok, false, key)
    assert.match(result.error, /refused/, key)
  }
  // the menu's own keys are refused too, after a safe key opens it
  assert.equal((await act("press", ["a"])).ok, true)
  for (const key of ["s", "o", "y", "enter"]) assert.equal((await act("press", [key])).ok, false, `menu ${key}`)
  assert.equal((await act("press", ["escape"])).ok, true)

  assert.deepEqual(outside, [])
  assert.deepEqual(contents(root), files)
  assert.equal(store.get(), before.session)
  assert.equal(viewJson(), before.view)
  assert.deepEqual(app.screen(), before.screen)
})

test("audit 11: while the user types, an agent's keys neither reach the text nor close it", async () => {
  const { app, act, view } = setup()
  const press = async (key: string) => {
    app.press(key)
    await new Promise((r) => setImmediate(r))
    app.settle()
  }
  for (const [open, text] of [["m", () => view().composer?.text], ["/", () => view().filter.text], [":", () => view().palette.query]] as const) {
    await press(open)
    await press("k")
    assert.equal(text(), "k", `${open} takes the user's key`)
    for (const key of ["j", "l", "escape", "down"]) assert.equal((await act("press", [key])).ok, false, `${key} after ${open}`)
    assert.equal(text(), "k", `${open} keeps only the user's text`)
    await press("escape")
  }
  // an agent cannot type, so opening a text field would only leave it stuck
  for (const key of ["/", ":"]) assert.equal((await act("press", [key])).ok, false, key)
  assert.equal((await act("press", ["j"])).ok, true, "back in the list its keys work")
})

test("typing, component steps and unbound keys are refused", async () => {
  const { act } = setup()
  assert.equal((await act("type", ["j"])).ok, false)
  assert.equal((await act("type", ["s"])).ok, false)
  assert.equal((await act("press", ["x"])).ok, false)
  assert.equal((await act("press", [])).ok, false)
  assert.equal((await act("press", ["j", "s"])).ok, false)
})

test("the policy follows user keybindings", () => {
  const press = (table: readonly Command[], k: string) =>
    agentPolicy(table, () => false)({ ref: "", component: "", label: "", action: "press", args: [k] })
  assert.equal(press(commands, "c"), true, "c compares clones by default")
  // the user moves suppress onto c, which clone.compare held: c now writes files
  const { commands: bound } = bindCommands(commands, { "finding.suppress": ["c"], "cursor.down": ["z"] })
  assert.equal(press(bound, "c"), false)
  assert.equal(press(bound, "z"), true)
})

test("a command marked safe opens its keys to agents, and a refused one says why", () => {
  const base = commands.find((c) => c.id === "cursor.down")
  assert.ok(base)
  const one = (agent: Command["agent"]) =>
    agentPolicy([{ ...base, keys: ["z"], agent }], () => false)({ ref: "", component: "", label: "", action: "press", args: ["z"] })
  assert.equal(one("safe"), true)
  assert.equal(one({ refused: "test" }), false)
  for (const c of commands) if (c.agent !== "safe") assert.ok(c.agent.refused.trim(), `${c.id} is refused without a reason`)
})

test("keys that start pi, open a diff or save a theme are refused", () => {
  const allow = agentPolicy(commands, () => false)
  const press = (k: string) => allow({ ref: "", component: "", label: "", action: "press", args: [k] })
  for (const k of ["p", "P", "d"]) assert.equal(press(k), false, k)
  // enter keeps a theme (writes config) and runs a palette entry
  assert.equal(press("enter"), false)
  // these open a text field, where an agent may neither type nor close it
  for (const k of [":", "/"]) assert.equal(press(k), false, k)
  for (const k of ["c", "n", "i", "T", "b"]) assert.equal(press(k), true, k)
})
