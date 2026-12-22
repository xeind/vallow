import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, test } from "node:test"
import { createStore, type Store } from "../core/store.ts"
import type { CloneFinding, DeadCodeFinding, Engine, Finding, RunResult } from "../core/types.ts"
import { startSessionServer, type SessionServer } from "../session/server.ts"
import { runCli, type CliIo } from "./index.ts"
import { SKILL_TEXT } from "./skill.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

function deadCode(id: string, path: string, symbol: string): DeadCodeFinding {
  return { id, engine: "fake", rule: "unused-export", at: { path, line: 3 }, type: "dead-code", symbol, actions: [] }
}

const first: Finding[] = [deadCode("aaaa0001", "src/a.ts", "unusedA"), deadCode("bbbb0002", "src/b.ts", "unusedB")]

let dir: string
let root: string
let store: Store
let server: SessionServer
let nextFindings: Finding[]
let runs: number

beforeEach(async () => {
  dir = temporaryFolder("vallow-cli-")
  root = realpathSync(temporaryFolder("vallow-repo-"))
  store = createStore(root, "fake")
  runs = 0
  nextFindings = first
  const engine: Engine = {
    name: "fake",
    run: async (): Promise<RunResult> => {
      runs++
      return { engineVersion: "1", elapsedMs: 1, findings: nextFindings }
    },
  }
  store.dispatch({ type: "run-started", at: 0 })
  store.dispatch({ type: "run-finished", at: 5, result: { engineVersion: "1", elapsedMs: 5, findings: first } })
  server = await startSessionServer({ store, engine, dir })
})

afterEach(() => server.close())

async function cli(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = ""
  let err = ""
  const io: CliIo = { out: (t) => (out += t + "\n"), err: (t) => (err += t + "\n"), dir, cwd: root }
  const code = await runCli(argv, io)
  return { code, out, err }
}

test("list shows the live session; get --json selects it with --repo", async () => {
  const list = await cli("session", "list", "--json")
  assert.equal(list.code, 0)
  const sessions = JSON.parse(list.out)
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].id, server.id)

  const get = await cli("session", "get", "--repo", ".", "--json")
  assert.equal(get.code, 0, get.err)
  const info = JSON.parse(get.out)
  assert.equal(info.root, root)
  assert.equal(info.findings, 2)
  assert.equal(info.run.state, "done")
})

test("findings --json returns every finding with its panel", async () => {
  const r = await cli("session", "findings", "--json")
  assert.equal(r.code, 0, r.err)
  const data = JSON.parse(r.out)
  assert.deepEqual(
    data.findings.map((f: { id: string; panel: string }) => [f.id, f.panel]),
    [
      ["aaaa0001", "dead-code"],
      ["bbbb0002", "dead-code"],
    ],
  )
  assert.equal(data.focus, null)
})

test("navigate moves the store's focus and marks the row in findings", async () => {
  const r = await cli("session", "navigate", server.id, "--finding", "bbbb0002")
  assert.equal(r.code, 0, r.err)
  assert.equal(store.get().focus, "bbbb0002")
  const text = await cli("session", "findings")
  assert.match(text.out, /^> bbbb0002 /m)
})

test("navigate to an unknown finding fails and leaves the focus alone", async () => {
  const r = await cli("session", "navigate", "--finding", "nope")
  assert.equal(r.code, 1)
  assert.match(r.err, /no finding nope/)
  assert.equal(store.get().focus, undefined)
})

test("note add, list and rm go through the store", async () => {
  const add = await cli("session", "note", "add", "--finding", "aaaa0001", "--body", "delete this export", "--json")
  assert.equal(add.code, 0, add.err)
  const note = JSON.parse(add.out)
  assert.match(note.id, /^agent-[0-9a-f]{8}$/)
  assert.deepEqual(
    store.get().notes.map((n) => [n.id, n.author, n.findingId, n.body]),
    [[note.id, "agent", "aaaa0001", "delete this export"]],
  )

  const second = JSON.parse((await cli("session", "note", "add", "--finding=bbbb0002", "--body=second", "--json")).out)
  assert.notEqual(second.id, note.id)
  const list = await cli("session", "note", "list", "--json")
  assert.deepEqual(
    JSON.parse(list.out).map((n: { id: string }) => n.id),
    [note.id, second.id],
  )

  const rm = await cli("session", "note", "rm", note.id)
  assert.equal(rm.code, 0, rm.err)
  assert.deepEqual(
    store.get().notes.map((n) => n.id),
    [second.id],
  )
  const again = await cli("session", "note", "rm", server.id, note.id)
  assert.equal(again.code, 1)
})

test("rerun runs the engine and reports what was fixed", async () => {
  nextFindings = [first[1] as Finding]
  const r = await cli("session", "rerun", "--json")
  assert.equal(r.code, 0, r.err)
  assert.equal(runs, 1)
  const info = JSON.parse(r.out)
  assert.equal(info.findings, 1)
  assert.equal(info.fixed, 1)
  const findings = JSON.parse((await cli("session", "findings", "--json")).out)
  assert.deepEqual(findings.fixed, ["aaaa0001"])
})

test("mark add and clear go through the store; --focus also moves the focus", async () => {
  const add = await cli("session", "mark", "add", "--finding", "aaaa0001", "--tone", "warning", "--label", "unused", "--focus", "--json")
  assert.equal(add.code, 0, add.err)
  assert.equal(JSON.parse(add.out).id, "mark-1")
  assert.equal(store.get().focus, "aaaa0001")
  await cli("session", "mark", "add", "--finding", "bbbb0002")
  assert.deepEqual(
    store.get().marks.map((m) => [m.id, m.findingId, m.tone, m.label]),
    [
      ["mark-1", "aaaa0001", "warning", "unused"],
      ["mark-2", "bbbb0002", "info", undefined],
    ],
  )
  const findings = await cli("session", "findings")
  assert.match(findings.out, /aaaa0001 .*\{warning\}/)

  const one = await cli("session", "mark", "clear", "--finding", "aaaa0001", "--json")
  assert.deepEqual(JSON.parse(one.out), { cleared: 1 })
  assert.deepEqual(
    store.get().marks.map((m) => m.id),
    ["mark-2"],
  )
  await cli("session", "mark", "clear")
  assert.deepEqual(store.get().marks, [])
})

test("mark add refuses an unknown finding or tone and leaves no mark", async () => {
  const unknown = await cli("session", "mark", "add", "--finding", "nope")
  assert.equal(unknown.code, 1)
  assert.equal((await cli("session", "mark", "add", "--finding", "aaaa0001", "--tone", "loud")).code, 2)
  assert.equal((await cli("session", "findings", "--focus")).code, 2)
  assert.deepEqual(store.get().marks, [])
})

test("a rerun drops the marks of fixed findings", async () => {
  await cli("session", "mark", "add", "--finding", "aaaa0001")
  await cli("session", "mark", "add", "--finding", "bbbb0002")
  nextFindings = [first[1] as Finding]
  await cli("session", "rerun")
  const data = JSON.parse((await cli("session", "findings", "--json")).out)
  assert.deepEqual(
    data.marks.map((m: { findingId: string }) => m.findingId),
    ["bbbb0002"],
  )
})

test("an audit run reports its summary and which findings the branch introduced", async () => {
  assert.equal((await cli("session", "findings", "--introduced")).code, 1)
  const audit = { base: "main", verdict: "fail", changedFiles: 12, introduced: ["bbbb0002"] }
  store.dispatch({ type: "run-finished", at: 9, result: { engineVersion: "1", elapsedMs: 1, findings: first, audit } })

  const get = JSON.parse((await cli("session", "get", "--json")).out)
  assert.deepEqual(get.audit, audit)
  assert.match((await cli("session", "get")).out, /^Audit: +vs main · fail · 1 introduced · 12 files$/m)

  const all = JSON.parse((await cli("session", "findings", "--json")).out)
  assert.deepEqual(
    all.findings.map((f: { id: string; introduced: boolean }) => [f.id, f.introduced]),
    [
      ["aaaa0001", false],
      ["bbbb0002", true],
    ],
  )
  const added = await cli("session", "findings", "--introduced")
  assert.equal(added.code, 0, added.err)
  assert.match(added.out, /^ {2}\+ bbbb0002 /m)
  assert.doesNotMatch(added.out, /aaaa0001/)
  assert.equal((await cli("session", "get", "--introduced")).code, 2)
})

test("compare diffs two copies of a clone, with instance numbers from 1", async () => {
  writeFileSync(join(root, "one.ts"), "// head\nfunction one(x) {\n  return x + 1\n}\n")
  writeFileSync(join(root, "two.ts"), "function two(x) {\n  return x + 1\n}\n")
  writeFileSync(join(root, "three.ts"), "function one(x) {\n  return x + 1\n}\n")
  const clone: CloneFinding = {
    id: "cccc0003", engine: "fake", rule: "duplicate-code", type: "clone", fingerprint: "f",
    at: { path: "one.ts", line: 2, endLine: 4 },
    instances: [
      { path: "one.ts", line: 2, endLine: 4 },
      { path: "two.ts", line: 1, endLine: 3 },
      { path: "three.ts", line: 1, endLine: 3 },
    ],
    lines: 3, tokens: 9, actions: [],
  }
  store.dispatch({ type: "run-finished", at: 9, result: { engineVersion: "1", elapsedMs: 1, findings: [...first, clone] } })

  const text = await cli("session", "compare", "--finding", "cccc0003")
  assert.equal(text.code, 0, text.err)
  assert.equal(text.out, "one.ts:2 ↔ two.ts:1 · 1 line differs\n~ 2: function one(x) {\n  → 1: function two(x) {\n  3:   return x + 1\n  4: }\n")

  const same = JSON.parse((await cli("session", "compare", "--finding", "cccc0003", "--right", "3", "--json")).out)
  assert.equal(same.differs, 0)
  assert.deepEqual(same.right, { path: "three.ts", line: 1, endLine: 3 })

  assert.equal((await cli("session", "compare", "--finding", "cccc0003", "--right", "4")).code, 1)
  assert.equal((await cli("session", "compare", "--finding", "cccc0003", "--left", "2", "--right", "2")).code, 1)
  assert.match((await cli("session", "compare", "--finding", "aaaa0001")).err, /not a clone/)
  assert.equal((await cli("session", "compare", "--finding", "cccc0003", "--left", "0")).code, 2)
})

test("two live sessions need --repo or an id", async () => {
  const other = createStore(join(root, "other"), "fake")
  const second = await startSessionServer({ store: other, engine: { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 0, findings: [] }) }, dir })
  try {
    const bare = await cli("session", "get")
    assert.equal(bare.code, 1)
    assert.match(bare.err, /2 live sessions/)
    const byRepo = await cli("session", "get", "--repo", root, "--json")
    assert.equal(JSON.parse(byRepo.out).id, server.id)
    const byId = await cli("session", "get", second.id, "--json")
    assert.equal(JSON.parse(byId.out).id, second.id)
  } finally {
    await second.close()
  }
})

test("usage errors exit 2 without touching a session", async () => {
  assert.equal((await cli("session", "navigate")).code, 2)
  assert.equal((await cli("session", "note", "add", "--finding", "aaaa0001")).code, 2)
  assert.equal((await cli("session", "findings", "--bogus")).code, 2)
  assert.equal((await cli("session", "frobnicate")).code, 2)
})

test("skill show prints the skill text", async () => {
  const r = await cli("skill", "show")
  assert.equal(r.code, 0)
  assert.equal(r.out, SKILL_TEXT + "\n")
  assert.match(r.out, /^name: vallow-review$/m)
})

test("a reader that closes the pipe early ends the CLI with exit 0 and no stack trace", async () => {
  const index = new URL("./index.ts", import.meta.url).pathname
  // 4 MB outruns the pipe buffer, so writes continue after the reader is gone.
  const script = `import { exitOnClosedPipe } from ${JSON.stringify(index)}
exitOnClosedPipe(process.stdout)
const line = "x".repeat(1023) + "\\n"
for (let i = 0; i < 4096; i++) process.stdout.write(line)`
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "pipe"] })
  let stderr = ""
  child.stderr.setEncoding("utf8").on("data", (c: string) => (stderr += c))
  child.stdout.once("data", () => child.stdout.destroy())
  const code = await new Promise((r) => child.on("close", r))
  assert.equal(stderr, "")
  assert.equal(code, 0)
})

/** Two user comments as the TUI's composer leaves them, one already resolved. */
function userComments(): void {
  const at = "2026-12-21T09:00:00.000Z"
  store.dispatch({ type: "note-added", note: { id: "user-1", author: "user", findingId: "aaaa0001", body: "is this used by the CLI?\nI think so", createdAt: at } })
  store.dispatch({ type: "note-added", note: { id: "user-2", author: "user", findingId: "bbbb0002", body: "old", createdAt: at } })
  store.dispatch({ type: "note-resolved", noteId: "user-2", at })
}

test("note list --author user --open shows the comments an agent should answer", async () => {
  userComments()
  await cli("session", "note", "add", "--finding", "aaaa0001", "--body", "agent's own")
  const open = await cli("session", "note", "list", "--author", "user", "--open", "--json")
  assert.equal(open.code, 0, open.err)
  assert.deepEqual(JSON.parse(open.out).map((n: { id: string }) => n.id), ["user-1"])
  const text = await cli("session", "note", "list", "--author", "user")
  assert.equal(text.out, "user-1  user  aaaa0001 src/a.ts:3 unusedA  open\n    is this used by the CLI?\n    I think so\nuser-2  user  bbbb0002 src/b.ts:3 unusedB  resolved\n    old\n")
  const get = await cli("session", "get", "--json")
  assert.equal(JSON.parse(get.out).openComments, 1)
  assert.equal((await cli("session", "note", "list", "--author", "bot")).code, 2)
  assert.equal((await cli("session", "findings", "--open")).code, 2)
})

test("note reply answers in the thread, and resolve and reopen act on its root", async () => {
  userComments()
  const reply = await cli("session", "note", "reply", "user-1", "--body", "no, only tests", "--json")
  assert.equal(reply.code, 0, reply.err)
  const first = JSON.parse(reply.out)
  assert.deepEqual(first.replyTo, "user-1")
  // a reply to the reply still hangs off the root
  const second = JSON.parse((await cli("session", "note", "reply", server.id, first.id, "--body", "removed it", "--json")).out)
  assert.deepEqual(
    store.get().notes.filter((n) => n.author === "agent").map((n) => [n.id, n.findingId, n.replyTo, n.body]),
    [
      [first.id, "aaaa0001", "user-1", "no, only tests"],
      [second.id, "aaaa0001", "user-1", "removed it"],
    ],
  )

  const resolve = await cli("session", "note", "resolve", second.id)
  assert.equal(resolve.out, "resolved user-1\n")
  assert.ok(store.get().notes.find((n) => n.id === "user-1")?.resolvedAt)
  assert.equal((await cli("session", "note", "list", "--open", "--json")).out.trim(), "[]")
  assert.equal((await cli("session", "note", "resolve", "user-1")).out, "user-1 is already resolved\n")

  const reopen = await cli("session", "note", "reopen", "user-1")
  assert.equal(reopen.out, "reopened user-1\n")
  assert.equal(store.get().notes.find((n) => n.id === "user-1")?.resolvedAt, undefined)

  const unknown = await cli("session", "note", "reply", "user-9", "--body", "x")
  assert.equal(unknown.code, 1)
  assert.match(unknown.err, /no note user-9/)
  assert.equal((await cli("session", "note", "reply", "user-1")).code, 2)
  assert.equal((await cli("session", "note", "resolve")).code, 2)
})

test("note list gives one entry per thread, with the replies nested under the root", async () => {
  userComments()
  store.dispatch({ type: "note-reopened", noteId: "user-2" })
  // the user answers in their own thread; review-3 D6 saw this listed as a second comment
  store.dispatch({ type: "note-added", note: { id: "user-3", author: "user", findingId: "bbbb0002", body: "still?", createdAt: "", replyTo: "user-2" } })
  const yes = JSON.parse((await cli("session", "note", "reply", "user-2", "--body", "yes", "--agent", "agy", "--json")).out)
  const open = await cli("session", "note", "list", "--author", "user", "--open", "--json")
  const threads = JSON.parse(open.out) as Array<{ id: string; replies: Array<{ id: string; agentName?: string }> }>
  assert.deepEqual(
    threads.map((t) => [t.id, t.replies.map((r) => r.id)]),
    [
      ["user-1", []],
      ["user-2", ["user-3", yes.id]],
    ],
  )
  const text = await cli("session", "note", "list", "--open")
  assert.match(text.out.replace(yes.id, "agent-1"), /^user-2 {2}user {2}bbbb0002 src\/b\.ts:3 unusedB {2}open\n {4}old\n {2}↳ user-3 {2}user\n {6}still\?\n {2}↳ agent-1 {2}agy\n {6}yes$/m)
})

test("note add and reply carry the agent's name; --agent elsewhere is a usage error", async () => {
  const add = await cli("session", "note", "add", "--finding", "aaaa0001", "--body", "hi", "--agent", "agy", "--json")
  const named = JSON.parse(add.out)
  assert.equal(named.agentName, "agy")
  // no --agent and no Rex pane: the note says only "agent"
  await cli("session", "note", "reply", named.id, "--body", "more")
  assert.deepEqual(
    store.get().notes.map((n) => [n.replyTo, n.agentName]),
    [
      [undefined, "agy"],
      [named.id, undefined],
    ],
  )
  assert.equal((await cli("session", "get", "--agent", "agy")).code, 2)
})

test("--help prints the usage of the command it follows, exit 0", async () => {
  const note = await cli("session", "note", "reply", "--help")
  assert.equal(note.code, 0)
  assert.equal(note.out, "Usage:\n  vallow session note reply [<session-id> | --repo <path>] <note-id> --body <text> [--agent <name>] [--json]\n")
  const notes = await cli("session", "note", "-h")
  assert.equal(notes.out.split("\n").filter((l) => l.startsWith("  vallow session note ")).length, 6)
  const all = await cli("session", "--help")
  assert.equal(all.code, 0)
  assert.match(all.out, /vallow skill show/)
  assert.match(all.out, /chosen for you/)
  assert.equal((await cli("skill", "--help")).out, all.out)
  assert.equal(all.err, "")
})

test("audit 18: a session folder another user owns is an error, not an empty list", async () => {
  // root owns /
  for (const argv of [["session", "list"], ["session", "get"]]) {
    let err = ""
    const code = await runCli(argv, { out: () => {}, err: (t) => (err += t), dir: "/", cwd: root })
    assert.equal(code, 1)
    assert.match(err, /^vallow: \/ belongs to another user/)
  }
})

test("audit 16: the installed skill file describes itself as `vallow skill show` does", () => {
  const description = (text: string) => /^description: (.+)$/m.exec(text)?.[1]
  const installed = readFileSync(new URL("../../skills/vallow-review/SKILL.md", import.meta.url), "utf8")
  assert.ok(description(SKILL_TEXT))
  assert.equal(description(installed), description(SKILL_TEXT))
})
