import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { createStore, type Store } from "../core/store.ts"
import type { DeadCodeFinding, Delegation, Engine, RunResult } from "../core/types.ts"
import { request } from "./client.ts"
import { startSessionServer, type SessionServer } from "./server.ts"

const LIMIT = { timeout: 30_000 }
const main = new URL("../main.ts", import.meta.url).pathname

function unused(id: string, symbol: string): DeadCodeFinding {
  return { id, engine: "fake", rule: "unused-exports", type: "dead-code", at: { path: "src/a.ts", line: 1 }, symbol, actions: [] }
}

/** An engine that reads the fixture: every `export function unusedX` is a finding. */
function fixtureEngine(root: string): Engine {
  return {
    name: "fake",
    run: async (): Promise<RunResult> => {
      const text = readFileSync(join(root, "src/a.ts"), "utf8")
      const findings = []
      if (text.includes("export function unusedA")) findings.push(unused("aaaa0001", "unusedA"))
      if (text.includes("export function unusedB")) findings.push(unused("bbbb0002", "unusedB"))
      return { engineVersion: "1", elapsedMs: 1, findings }
    },
  }
}

// The fake agent: reads the session and delegation ids out of its prompt,
// deletes unusedA from the fixture, leaves a note, and re-runs through the
// real `vallow session` entry point, as the prompt tells pi to.
const FAKE_AGENT = `
const { execFileSync } = require("node:child_process")
const { readFileSync, writeFileSync } = require("node:fs")
const [main, root, prompt] = process.argv.slice(1)
const session = /session (\\w+);/.exec(prompt)[1]
const delegation = /--delegation (d-\\d+)/.exec(prompt)[1]
const file = root + "/src/a.ts"
writeFileSync(file, readFileSync(file, "utf8").replace("export function unusedA() {}\\n", ""))
const vallow = (...a) => execFileSync(process.execPath, [main, "session", ...a], { encoding: "utf8" })
vallow("note", "add", session, "--finding", "aaaa0001", "--body", "removed unusedA")
process.stdout.write(vallow("rerun", session, "--delegation", delegation))
`

interface Rig {
  root: string
  store: Store
  server: SessionServer
  splits: string[][]
  agentOutput: Promise<string>
}

async function rig(t: TestContext): Promise<Rig> {
  const dir = mkdtempSync(join(tmpdir(), "vallow-dlg-"))
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vallow-dlg-repo-")))
  writeFileSync(join(root, "package.json"), "{}\n")
  mkdirSync(join(root, "src"))
  writeFileSync(join(root, "src/a.ts"), "export function unusedA() {}\nexport function unusedB() {}\n")
  const engine = fixtureEngine(root)
  const store = createStore(root, "fake")
  store.dispatch({ type: "run-started", at: 0 })
  store.dispatch({ type: "run-finished", at: 1, result: await engine.run(root, { args: [] }) })

  const splits: string[][] = []
  let resolveOutput: (s: string) => void = () => {}
  const agentOutput = new Promise<string>((r) => (resolveOutput = r))
  // Stands in for `rex split`: starts the fake agent with the prompt pi would get, and returns at once like rex.
  const runner = async (argv: string[]): Promise<string> => {
    splits.push(argv)
    const prompt = argv[argv.length - 1] ?? ""
    const child = spawn(process.execPath, ["-e", FAKE_AGENT, main, root, prompt], {
      env: { ...process.env, VALLOW_SESSION_DIR: dir },
      stdio: ["ignore", "pipe", "inherit"],
    })
    t.after(() => child.kill("SIGKILL"))
    let out = ""
    child.stdout.setEncoding("utf8").on("data", (c: string) => (out += c))
    child.on("exit", () => resolveOutput(out))
    return JSON.stringify({ block_ids: ["block:fake-pi"] })
  }
  const server = await startSessionServer({ store, engine, dir, env: { REX_BLOCK: "block:vallow" }, runner })
  t.after(() => server.close())
  return { root, store, server, splits, agentOutput }
}

function settled(store: Store, id: string): Promise<Delegation> {
  return new Promise((resolve) => {
    const check = () => {
      const d = store.get().delegations.find((x) => x.id === id)
      if (d?.outcome) {
        stop()
        resolve(d)
      }
    }
    const stop = store.subscribe(check)
    check()
  })
}

test("a fake agent drives one finding from delegated to fixed", LIMIT, async (t) => {
  const { root, store, server, splits, agentOutput } = await rig(t)
  const launch = await server.delegate(["aaaa0001"])
  assert.deepEqual(launch, { pane: "block:fake-pi" })
  assert.equal(splits.length, 1)

  const open = store.get().delegations
  assert.deepEqual(
    open.map((d) => [d.id, d.findingIds, d.agent, d.pane, d.outcome]),
    [["d-1", ["aaaa0001"], "pi", "block:fake-pi", undefined]],
  )

  const d = await settled(store, "d-1")
  assert.deepEqual(d.outcome?.fixed, ["aaaa0001"])
  assert.deepEqual(d.outcome?.remaining, [])
  assert.match(await agentOutput, /^d-1: fixed aaaa0001; remaining none$/m)
  assert.ok(!readFileSync(join(root, "src/a.ts"), "utf8").includes("unusedA"))
  assert.deepEqual(
    store.get().notes.map((n) => [n.author, n.findingId, n.body]),
    [["agent", "aaaa0001", "removed unusedA"]],
  )
  assert.deepEqual(
    store.get().result?.findings.map((f) => f.id),
    ["bbbb0002"],
  )
})

test("a finding the agent did not fix settles as remaining", LIMIT, async (t) => {
  const { store, server } = await rig(t)
  await server.delegate(["aaaa0001", "bbbb0002"])
  const d = await settled(store, "d-1")
  assert.deepEqual(d.outcome?.fixed, ["aaaa0001"])
  assert.deepEqual(d.outcome?.remaining, ["bbbb0002"])
})

test("a plain rerun leaves a delegation open; unknown or settled ids are refused", LIMIT, async (t) => {
  const { store } = await rig(t)
  // Outside Rex nothing starts: the delegation is recorded with no pane.
  const quiet = await startSessionServer({ store, engine: fixtureEngine(store.get().root), dir: mkdtempSync(join(tmpdir(), "vallow-dlg-")), env: {} })
  t.after(() => quiet.close())
  const launch = await quiet.delegate(["bbbb0002"])
  assert.equal(launch.pane, null)
  assert.ok(launch.pane === null && launch.prompt.includes(`session ${quiet.id};`))
  const d = store.get().delegations.find((x) => x.pane === null)
  assert.ok(d)

  assert.equal((await request(quiet.path, { op: "rerun" })).ok, true)
  assert.equal(store.get().delegations.find((x) => x.id === d.id)?.outcome, undefined)

  const unknown = await request(quiet.path, { op: "rerun", delegation: "d-99" })
  assert.deepEqual(unknown, { ok: false, error: "no delegation d-99" })
  const ok = await request(quiet.path, { op: "rerun", delegation: d.id }, 10_000)
  assert.equal(ok.ok, true)
  const again = await request(quiet.path, { op: "rerun", delegation: d.id })
  assert.deepEqual(again, { ok: false, error: `${d.id} is already settled` })
})

test("delegating an unknown finding records nothing and starts nothing", LIMIT, async (t) => {
  const { store, server, splits } = await rig(t)
  await assert.rejects(server.delegate(["nope"]), /no finding nope/)
  assert.deepEqual(store.get().delegations, [])
  assert.deepEqual(splits, [])
})
