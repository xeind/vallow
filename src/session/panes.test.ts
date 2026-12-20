import assert from "node:assert/strict"
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { createStore } from "../core/store.ts"
import type { Engine } from "../core/types.ts"
import { agentOf, commentsPrompt } from "./panes.ts"
import { startSessionServer } from "./server.ts"

/** `rex block call process` replies, measured 2026-12-21 (pi, agy) and inferred (claude). */
const fg = (name: string, argv0: string, path: string, cwd = "/repo") => ({
  last_exit: null,
  foreground: { pid: 1, name, argv0, path, invoked_path: path, cwd },
})
const PROCESSES: Record<string, unknown> = {
  "block:pi": fg("node", "pi", "/opt/node/bin/node", "/Users/me/dev/app"),
  "block:agy": fg("agy", "/Users/me/.local/bin/agy", "/Users/me/.local/bin/agy"),
  "block:claude": { foreground: { name: "2.1.353", argv0: "claude", path: "/Users/me/.local/share/claude/versions/2.1.353", invoked_path: "/Users/me/.local/bin/claude", cwd: "/x" } },
  "block:shell": fg("zsh", "-zsh", "/bin/zsh"),
  "block:vallow": fg("node", "node", "/opt/node/bin/node"),
}

/**
 * A fake `rex` first on PATH: answers `block ls` and `block call process`
 * from the tables above, logs every call, and fails for block:gone.
 */
function fakeRex(t: TestContext): { log: () => string[][] } {
  const bin = mkdtempSync(join(tmpdir(), "vallow-rex-"))
  const logPath = join(bin, "log")
  writeFileSync(logPath, "")
  const blocks = ["block:vallow", "block:pi", "block:shell", "block:agy", "block:claude", "block:web"].map((id) => ({
    block_id: id,
    label: id === "block:agy" ? "review" : id === "block:claude" ? "shell" : "",
  }))
  const script = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs")
const argv = process.argv.slice(2)
appendFileSync(${JSON.stringify(logPath)}, JSON.stringify(argv) + "\\n")
const b = argv[argv.indexOf("-b") + 1]
if (b === "block:gone" || b === "block:web") {
  process.stderr.write("Error: block target \\"" + b + "\\" not found\\n")
  process.exit(3)
}
if (argv[1] === "ls") process.stdout.write(${JSON.stringify(JSON.stringify({ blocks }))})
if (argv[1] === "call") process.stdout.write(JSON.stringify(${JSON.stringify(PROCESSES)}[b] ?? {}))
`
  const rex = join(bin, "rex")
  writeFileSync(rex, script)
  chmodSync(rex, 0o755)
  const before = process.env.PATH
  process.env.PATH = `${bin}:${before ?? ""}`
  t.after(() => (process.env.PATH = before))
  return { log: () => readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) }
}

async function server(t: TestContext, env: NodeJS.ProcessEnv) {
  const store = createStore("/repo", "fake")
  const engine: Engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 1, findings: [] }) }
  const s = await startSessionServer({ store, engine, dir: mkdtempSync(join(tmpdir(), "vallow-panes-")), env, command: "vallow2" })
  t.after(() => s.close())
  return { store, server: s }
}

test("agentOf reads argv0 before the binary's name", () => {
  assert.deepEqual(agentOf(PROCESSES["block:pi"]), { agent: "pi", cwd: "/Users/me/dev/app" })
  assert.deepEqual(agentOf(PROCESSES["block:claude"]), { agent: "claude", cwd: "/x" })
  assert.equal(agentOf(PROCESSES["block:shell"]), undefined)
  assert.equal(agentOf({}), undefined)
  assert.equal(agentOf("nope"), undefined)
})

test("list finds the agent panes in Vallow's session, not Vallow itself or a shell", async (t) => {
  const rex = fakeRex(t)
  const { server: s } = await server(t, { REX_BLOCK: "block:vallow" })
  assert.deepEqual(await s.agents.list(), [
    { block: "block:pi", agent: "pi", label: "app" },
    { block: "block:agy", agent: "agy", label: "review" },
    { block: "block:claude", agent: "claude", label: "x" },
  ])
  assert.deepEqual(rex.log()[0], ["block", "ls", "-s", "block:vallow", "--json"])
})

test("outside Rex there are no panes and rex is never called", async (t) => {
  const rex = fakeRex(t)
  const { server: s } = await server(t, {})
  assert.deepEqual(await s.agents.list(), [])
  assert.deepEqual(rex.log(), [])
})

test("send types the prompt as one line, presses enter, and fails on a gone pane", async (t) => {
  const rex = fakeRex(t)
  const { store, server: s } = await server(t, { REX_BLOCK: "block:vallow" })
  store.dispatch({ type: "note-added", note: { id: "user-1", author: "user", findingId: "f", body: "?", createdAt: "" } })
  const prompt = s.agents.prompt()
  assert.ok(!prompt.includes("\n"))
  assert.match(prompt, new RegExp(`^I left 1 open comment in Vallow session ${s.id} \\(/repo\\)\\.`))
  assert.ok(prompt.includes(`\`vallow2 session note list ${s.id} --author user --open\``))

  await s.agents.send("block:pi", "line one\nline two")
  assert.deepEqual(rex.log(), [
    ["block", "send", "-b", "block:pi", "--", "line one line two"],
    ["block", "send-key", "-b", "block:pi", "enter"],
  ])
  await assert.rejects(s.agents.send("block:gone", prompt), /not found/)
})

test("the prompt counts comments and names every step", () => {
  const p = commentsPrompt({ command: "node /v/main.ts", sessionId: "s1", root: "/r", open: 3 })
  assert.equal(
    p,
    "I left 3 open comments in Vallow session s1 (/r). Run Vallow's CLI as `node /v/main.ts`, not a `vallow` on PATH. " +
      "First run `node /v/main.ts skill show` and follow it. Read them with `node /v/main.ts session note list s1 --author user --open`, " +
      'answer each in its thread with `node /v/main.ts session note reply s1 <note-id> --body "<answer>"`, ' +
      "resolve the ones you fixed with `node /v/main.ts session note resolve s1 <note-id>`, then run `node /v/main.ts session rerun s1`.",
  )
})
