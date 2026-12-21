import assert from "node:assert/strict"
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { createStore } from "../core/store.ts"
import type { Engine } from "../core/types.ts"
import { agentOf, callerAgent, commentsPrompt, inputDraft, statusOf, visibleText } from "./panes.ts"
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
  "block:drafty": fg("agy", "agy", "/bin/agy"),
  "block:blank": fg("codex", "codex", "/bin/codex"),
}

const RULE = "─".repeat(40)
/** Screens as `rex capture --trim` prints them: pi and agy measured 2026-12-21. */
const SCREENS: Record<string, string> = {
  "block:pi": `earlier output\n\n${"─".repeat(20)} claude-bridge/claude-sonnet-5-5:medium ─\n\n${RULE}\n~/d/app · main     ctx 108k\n`,
  "block:agy": `  • done\n\n${RULE}\n>\n${RULE}\n? for shortcuts      auto · medium\n`,
  "block:claude": `╭${RULE}╮\n│ >${" ".repeat(39)}│\n╰${RULE}╯\n  ? for shortcuts\n`,
  "block:drafty": `${RULE}\n> be the mi\n${RULE}\n`,
  "block:blank": "▌ Ask Codex to do anything\n",
}
const STATUS: Record<string, unknown> = {
  "block:pi": { records: [{ state: "done", title: "old", updated_at: "2026-12-21T01:00:00Z" }, { state: "working", title: "Fix the parser", updated_at: "2026-12-21T02:00:00Z" }] },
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
if (argv[1] === "call" && argv[4] === "process") process.stdout.write(JSON.stringify(${JSON.stringify(PROCESSES)}[b] ?? {}))
if (argv[1] === "call" && argv[4] === "program_status") process.stdout.write(JSON.stringify(${JSON.stringify(STATUS)}[b] ?? { records: [] }))
if (argv[0] === "capture") process.stdout.write(${JSON.stringify(SCREENS)}[b] ?? "")
`
  const rex = join(bin, "rex")
  writeFileSync(rex, script)
  chmodSync(rex, 0o755)
  // runCommand prefers $REX_BIN_DIR/rex, then PATH: point both at the fake.
  const before = { PATH: process.env.PATH, REX_BIN_DIR: process.env.REX_BIN_DIR }
  process.env.PATH = `${bin}:${before.PATH ?? ""}`
  process.env.REX_BIN_DIR = bin
  t.after(() => {
    process.env.PATH = before.PATH
    if (before.REX_BIN_DIR === undefined) delete process.env.REX_BIN_DIR
    else process.env.REX_BIN_DIR = before.REX_BIN_DIR
  })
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
    { block: "block:pi", agent: "pi", label: "app", cwd: "/Users/me/dev/app", state: "working", title: "Fix the parser", input: "empty" },
    { block: "block:agy", agent: "agy", label: "review", cwd: "/repo", input: "empty" },
    { block: "block:claude", agent: "claude", label: "x", cwd: "/x", input: "empty" },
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
  assert.deepEqual(rex.log().slice(-2), [
    ["block", "send", "-b", "block:pi", "--", "line one line two"],
    ["block", "send-key", "-b", "block:pi", "enter"],
  ])
  await assert.rejects(s.agents.send("block:gone", prompt), /not found/)
  await assert.rejects(s.agents.send("block:shell", prompt), /no longer runs an agent/)
})

test("send refuses a pane with an unsent draft or an input line it cannot find, and types nothing", async (t) => {
  const rex = fakeRex(t)
  const { server: s } = await server(t, { REX_BLOCK: "block:vallow" })
  await assert.rejects(s.agents.send("block:drafty", "hi"), { message: 'agy has an unsent draft ("be the mi"); send or clear it there first' })
  await assert.rejects(s.agents.send("block:blank", "hi"), { message: "cannot find codex's input line; use copy prompt instead" })
  assert.deepEqual(rex.log().filter((a) => a[1] === "send" || a[1] === "send-key"), [])
})

test("a faint placeholder is not a draft; typed text and truecolour rules are kept", () => {
  // Claude Code 2026-12-21, from rex capture --format vt: rules in a truecolour
  // (38;2;…, whose 2 is not faint), the placeholder in SGR 2, a cursor-forward as a space.
  const rule = "\x1b[38;2;136;136;136m" + "─".repeat(40) + "\x1b[0m\r\n"
  const box = (input: string) => rule + input + "\r\n" + rule
  const placeholder = box("❯ \x1b[0m\x1b[2mTry\x1b[1C\"refactor\x1b[1C<filepath>\"\x1b[0m")
  assert.equal(inputDraft(visibleText(placeholder)), "")
  assert.equal(inputDraft(visibleText(box("❯ my\x1b[1Cdraft"))), "my draft")
  assert.equal(visibleText("a\x1b[2mb\x1b[22mc\x1b[2;38;5;8md\x1b[mE"), "acE")
})

test("inputDraft reads the box between the last two rules", () => {
  assert.equal(inputDraft(SCREENS["block:pi"] ?? ""), "")
  assert.equal(inputDraft(SCREENS["block:agy"] ?? ""), "")
  assert.equal(inputDraft(SCREENS["block:claude"] ?? ""), "")
  assert.equal(inputDraft(SCREENS["block:drafty"] ?? ""), "be the mi")
  assert.equal(inputDraft(`${RULE}\nline one\n  line two\n${RULE}\nstatus`), "line one\nline two")
  assert.equal(inputDraft("no box here\n"), undefined)
})

test("statusOf takes the newest record", () => {
  assert.deepEqual(statusOf(STATUS["block:pi"]), { state: "working", title: "Fix the parser" })
  assert.deepEqual(statusOf({ records: [] }), {})
  assert.deepEqual(statusOf("x"), {})
})

test("with this build on PATH, the prompt says plain vallow in one short sentence", () => {
  const p = commentsPrompt({ command: "vallow", sessionId: "s1", root: "/r", open: 1 })
  assert.match(p, /^I left 1 open comment in Vallow session s1 \(\/r\)\. Use `vallow` \(on PATH, this build\)\. First run `vallow skill show`/)
  assert.ok(!p.includes("not a"))
})

test("the prompt counts comments and names every step", () => {
  const p = commentsPrompt({ command: "node /v/main.ts", sessionId: "s1", root: "/r", open: 3 })
  assert.equal(
    p,
    "I left 3 open comments in Vallow session s1 (/r). Run Vallow's CLI as `node /v/main.ts`; a `vallow` on PATH may be another version. " +
      "First run `node /v/main.ts skill show` and follow it. Read them with `node /v/main.ts session note list s1 --author user --open`, " +
      'answer each in its thread with `node /v/main.ts session note reply s1 <note-id> --body "<answer>"`, ' +
      "resolve the ones you fixed with `node /v/main.ts session note resolve s1 <note-id>`, then run `node /v/main.ts session rerun s1`.",
  )
})

test("callerAgent names the agent whose pane runs the CLI", async (t) => {
  fakeRex(t)
  assert.equal(await callerAgent({ REX_BLOCK: "block:pi" }), "pi")
  assert.equal(await callerAgent({ REX_BLOCK: "block:shell" }), undefined)
  assert.equal(await callerAgent({ REX_BLOCK: "block:gone" }), undefined)
  assert.equal(await callerAgent({}), undefined)
})
