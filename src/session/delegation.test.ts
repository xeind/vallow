import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { createStore, rerun, runIdle, type Store } from "../core/store.ts"
import type { DeadCodeFinding, Delegation, Engine, RunResult } from "../core/types.ts"
import { request } from "./client.ts"
import { vallowCommand } from "./delegate.ts"
import { startSessionServer, type SessionServer } from "./server.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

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

// The fake agent: reads the CLI command, the session and the delegation
// out of its prompt, deletes unusedA from the fixture, leaves a note, and
// re-runs through that command in a shell, as the prompt tells pi to.
const FAKE_AGENT = `
const { execFileSync } = require("node:child_process")
const { readFileSync, writeFileSync } = require("node:fs")
const [root, prompt] = process.argv.slice(1)
const command = /Run Vallow's CLI as \`([^\`]+)\`/.exec(prompt)[1]
const session = /session (\\w+);/.exec(prompt)[1]
const delegation = /--delegation (d-\\d+)/.exec(prompt)[1]
const file = root + "/src/a.ts"
writeFileSync(file, readFileSync(file, "utf8").replace("export function unusedA() {}\\n", ""))
const vallow = (...a) => execFileSync("/bin/sh", ["-c", command + ' session "$@"', "sh", ...a], { encoding: "utf8" })
vallow("note", "add", session, "--finding", "aaaa0001", "--body", "removed unusedA")
process.stdout.write(vallow("rerun", session, "--delegation", delegation))
`

interface AgentExit {
  code: number | null
  stdout: string
  stderr: string
}

interface Rig {
  root: string
  store: Store
  server: SessionServer
  splits: string[][]
  agentExit: Promise<AgentExit>
}

async function rig(t: TestContext): Promise<Rig> {
  const dir = temporaryFolder("vallow-dlg-")
  const root = realpathSync(temporaryFolder("vallow-dlg-repo-"))
  writeFileSync(join(root, "package.json"), "{}\n")
  mkdirSync(join(root, "src"))
  writeFileSync(join(root, "src/a.ts"), "export function unusedA() {}\nexport function unusedB() {}\n")
  const engine = fixtureEngine(root)
  const store = createStore(root, "fake")
  store.dispatch({ type: "run-started", at: 0 })
  store.dispatch({ type: "run-finished", at: 1, result: await engine.run(root, { args: [] }) })

  const splits: string[][] = []
  let resolveExit: (e: AgentExit) => void = () => {}
  const agentExit = new Promise<AgentExit>((r) => (resolveExit = r))
  // Stands in for `rex split`: starts the fake agent with the prompt pi would get, and returns at once like rex.
  const runner = async (argv: string[]): Promise<string> => {
    splits.push(argv)
    const prompt = argv[argv.length - 1] ?? ""
    const child = spawn(process.execPath, ["-e", FAKE_AGENT, root, prompt], {
      env: { ...process.env, VALLOW_SESSION_DIR: dir },
      stdio: ["ignore", "pipe", "pipe"],
    })
    t.after(() => child.kill("SIGKILL"))
    let stdout = ""
    let stderr = ""
    child.stdout.setEncoding("utf8").on("data", (c: string) => (stdout += c))
    child.stderr.setEncoding("utf8").on("data", (c: string) => (stderr += c))
    child.on("close", (code) => resolveExit({ code, stdout, stderr }))
    return JSON.stringify({ block_ids: ["block:fake-pi"] })
  }
  const command = vallowCommand(process.execPath, [process.execPath, main])
  const server = await startSessionServer({ store, engine, dir, env: { REX_BLOCK: "block:vallow" }, runner, command })
  t.after(() => server.close())
  return { root, store, server, splits, agentExit }
}

/**
 * The delegation once settled. The agent's rerun settles it before the
 * agent exits, so an agent that exits first has failed: say why at once.
 */
async function settled(rig: Rig, id: string): Promise<Delegation> {
  const exit = await rig.agentExit
  const d = rig.store.get().delegations.find((x) => x.id === id)
  if (!d?.outcome) assert.fail(`agent exited ${exit.code} without settling ${id}:\n${exit.stderr}${exit.stdout}`)
  return d
}

test("a fake agent drives one finding from delegated to fixed", LIMIT, async (t) => {
  const r = await rig(t)
  const { root, store, server, splits } = r
  const launch = await server.delegate(["aaaa0001"])
  assert.deepEqual(launch, { pane: "block:fake-pi" })
  assert.equal(splits.length, 1)

  const open = store.get().delegations
  assert.deepEqual(
    open.map((d) => [d.id, d.findingIds, d.agent, d.pane, d.outcome]),
    [["d-1", ["aaaa0001"], "pi", "block:fake-pi", undefined]],
  )

  const d = await settled(r, "d-1")
  assert.deepEqual(d.outcome?.fixed, ["aaaa0001"])
  assert.deepEqual(d.outcome?.remaining, [])
  assert.match((await r.agentExit).stdout, /^d-1: fixed aaaa0001; remaining none$/m)
  assert.ok(!readFileSync(join(root, "src/a.ts"), "utf8").includes("unusedA"))
  assert.deepEqual(
    store.get().notes.map((n) => [n.author, n.findingId, n.body]),
    [["agent", "aaaa0001", "removed unusedA"]],
  )
  assert.deepEqual(
    store.get().result?.findings.map((f) => f.id),
    ["bbbb0002"],
  )
  const seen = await request(server.path, { op: "findings" })
  assert.ok(seen.ok)
  assert.deepEqual(
    (seen.data as { delegations: Delegation[] }).delegations.map((x) => [x.id, x.pane, x.outcome?.fixed]),
    [["d-1", "block:fake-pi", ["aaaa0001"]]],
  )
})

test("a finding the agent did not fix settles as remaining", LIMIT, async (t) => {
  const r = await rig(t)
  await r.server.delegate(["aaaa0001", "bbbb0002"])
  const d = await settled(r, "d-1")
  assert.deepEqual(d.outcome?.fixed, ["aaaa0001"])
  assert.deepEqual(d.outcome?.remaining, ["bbbb0002"])
})

test("a plain rerun leaves a delegation open; unknown or settled ids are refused", LIMIT, async (t) => {
  const { store } = await rig(t)
  // Outside Rex nothing starts: the delegation is recorded with no pane.
  const quiet = await startSessionServer({ store, engine: fixtureEngine(store.get().root), dir: temporaryFolder("vallow-dlg-"), env: {} })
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

test("audit 14: an agent's re-run that another waiting run overtakes still settles", LIMIT, async (t) => {
  const { store } = await rig(t)
  const base = fixtureEngine(store.get().root)
  const slow: Engine = { name: "fake", run: async (dir, o) => (await new Promise((r) => setTimeout(r, 60)), base.run(dir, o)) }
  const server = await startSessionServer({ store, engine: slow, dir: temporaryFolder("vallow-dlg-"), env: {} })
  t.after(() => server.close())
  await server.delegate(["aaaa0001"])
  void rerun(store, slow, [])
  // the user's run waits too, and is first in line
  void runIdle(store).then(() => rerun(store, slow, []))
  const reply = await request(server.path, { op: "rerun", delegation: "d-1" }, 10_000)
  assert.equal(reply.ok, true, reply.ok ? "" : reply.error)
})

test("a degraded rerun refuses to settle and says why", LIMIT, async (t) => {
  const { store } = await rig(t)
  const root = store.get().root
  const base = fixtureEngine(root)
  // fallow could not parse a file: findings vanish, but nothing was fixed.
  const degraded: Engine = {
    name: "fake",
    run: async (dir, o) => ({
      ...(await base.run(dir, o)),
      findings: [],
      diagnostics: [{ code: "source-parse-degraded", message: "src/a.ts did not parse", degradesAnalysis: true }],
    }),
  }
  const server = await startSessionServer({ store, engine: degraded, dir: temporaryFolder("vallow-dlg-"), env: {} })
  t.after(() => server.close())
  await server.delegate(["aaaa0001"])
  const reply = await request(server.path, { op: "rerun", delegation: "d-1" }, 10_000)
  assert.deepEqual(reply, { ok: false, error: "analysis incomplete (src/a.ts did not parse); d-1 stays open" })
  assert.equal(store.get().delegations[0]?.outcome, undefined)
})

/** A server whose `rex split` waits until the test lets it answer or fail. */
async function heldLaunch(t: TestContext) {
  const { store } = await rig(t)
  const prompts: string[] = []
  const waiting: Array<{ open(): void; fail(): void }> = []
  const runner = (argv: string[]) =>
    new Promise<string>((resolve, reject) => {
      prompts.push(argv.at(-1) ?? "")
      const block = `block:pi-${prompts.length}`
      waiting.push({ open: () => resolve(JSON.stringify({ block_ids: [block] })), fail: () => reject(new Error("rex: no server")) })
    })
  const server = await startSessionServer({
    store, engine: fixtureEngine(store.get().root), dir: temporaryFolder("vallow-dlg-"), env: { REX_BLOCK: "block:vallow" }, runner,
  })
  t.after(() => server.close())
  return { store, server, prompts, waiting }
}

test("audit 4: hand-offs that overlap in time get their own ids, and both are tracked", LIMIT, async (t) => {
  const { store, server, prompts, waiting } = await heldLaunch(t)
  const both = [server.delegate(["aaaa0001"]), server.delegate(["bbbb0002"])]
  for (const w of waiting) w.open()
  await Promise.all(both)
  assert.deepEqual(prompts.map((p) => /--delegation (d-\d+)/.exec(p)?.[1]), ["d-1", "d-2"])
  assert.deepEqual(
    store.get().delegations.map((d) => [d.id, d.findingIds, d.pane]),
    [["d-1", ["aaaa0001"], "block:pi-1"], ["d-2", ["bbbb0002"], "block:pi-2"]],
  )
})

test("audit 4: a finding an agent holds is refused, from the CLI too, until that hand-off settles", LIMIT, async (t) => {
  const { server, prompts, waiting } = await heldLaunch(t)
  const refused = { ok: false, error: "aaaa0001 is already handed to pi (d-1); `vallow session rerun --delegation d-1` settles it" }
  const first = server.delegate(["aaaa0001"])
  assert.deepEqual(await request(server.path, { op: "delegate", findingIds: ["bbbb0002", "aaaa0001"] }), refused, "while pi is still opening")
  waiting[0]?.open()
  await first
  assert.deepEqual(await request(server.path, { op: "delegate", findingIds: ["aaaa0001"] }), refused, "while pi works")
  assert.equal(prompts.length, 1, "no second agent started")
  assert.equal((await request(server.path, { op: "rerun", delegation: "d-1" }, 10_000)).ok, true)
  const retry = server.delegate(["aaaa0001"])
  waiting[1]?.open()
  assert.deepEqual(await retry, { pane: "block:pi-2" })
})

test("audit 4: a hand-off whose agent did not start leaves its findings free", LIMIT, async (t) => {
  const { store, server, waiting } = await heldLaunch(t)
  const first = server.delegate(["aaaa0001"])
  waiting[0]?.fail()
  await assert.rejects(first, /no server/)
  assert.deepEqual(store.get().delegations, [])
  const retry = server.delegate(["aaaa0001"])
  waiting[1]?.open()
  await retry
})

test("audit 4: an agent that settles before its launch returns keeps its outcome", LIMIT, async (t) => {
  const { store, server, waiting } = await heldLaunch(t)
  const first = server.delegate(["aaaa0001"])
  assert.equal((await request(server.path, { op: "rerun", delegation: "d-1" }, 10_000)).ok, true)
  waiting[0]?.open()
  await first
  assert.deepEqual(store.get().delegations.map((d) => [d.pane, d.outcome?.remaining]), [["block:pi-1", ["aaaa0001"]]])
})

test("delegating an unknown finding records nothing and starts nothing", LIMIT, async (t) => {
  const { store, server, splits } = await rig(t)
  await assert.rejects(server.delegate(["nope"]), /no finding nope/)
  assert.deepEqual(store.get().delegations, [])
  assert.deepEqual(splits, [])
})
