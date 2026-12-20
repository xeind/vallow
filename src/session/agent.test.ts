import assert from "node:assert/strict"
import { cpSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { createTestApp } from "tui"
import { createAgent } from "tui/agent"
import { createStore } from "../core/store.ts"
import type { Engine, RunResult } from "../core/types.ts"
import { parseReport } from "../engines/fallow.ts"
import { vallowApp } from "../ui/app.ts"
import { bindCommands, commands, type Command } from "../ui/commands.ts"
import { AGENT_SAFE_COMMANDS, agentPolicy } from "./agent.ts"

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
  const root = mkdtempSync(join(tmpdir(), "vallow-agent-"))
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
  const agent = createAgent(app, { allow: agentPolicy(table) })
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

test("typing, component steps and unbound keys are refused", async () => {
  const { act } = setup()
  assert.equal((await act("type", ["j"])).ok, false)
  assert.equal((await act("type", ["s"])).ok, false)
  assert.equal((await act("press", ["x"])).ok, false)
  assert.equal((await act("press", [])).ok, false)
  assert.equal((await act("press", ["j", "s"])).ok, false)
})

test("the policy follows user keybindings", () => {
  const { commands: bound } = bindCommands(commands, { "finding.suppress": ["x"], "cursor.down": ["n"] })
  const allow = agentPolicy(bound)
  const press = (k: string) => allow({ ref: "", component: "", label: "", action: "press", args: [k] })
  assert.equal(press("x"), false)
  assert.equal(press("n"), true)
  assert.equal(press("j"), false)
})

test("every safe id names a command in the table", () => {
  const ids = commands.map((c) => c.id)
  for (const id of AGENT_SAFE_COMMANDS) assert.ok(ids.includes(id), id)
})
