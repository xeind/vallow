import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, statSync, symlinkSync } from "node:fs"
import { createConnection } from "node:net"
import { userInfo } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { createStore } from "../core/store.ts"
import type { Engine } from "../core/types.ts"
import { listSessions } from "./client.ts"
import { parseRequest } from "./protocol.ts"
import { startSessionServer, type SessionServer } from "./server.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

const engine: Engine = { name: "fake", run: async () => ({ engineVersion: "1", elapsedMs: 0, findings: [] }) }

// A listening server or a live child keeps the test process alive: a failed
// assertion must not skip their cleanup, and no wait may last forever.
const LIMIT = { timeout: 10_000 }

async function serve(t: TestContext, dir: string): Promise<SessionServer> {
  const server = await startSessionServer({ store: createStore("/r", "fake"), engine, dir })
  t.after(() => server.close())
  return server
}

function within<T>(ms: number, what: string, p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: nothing in ${ms} ms`)), ms)
  })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

test("the session directory is private and close removes the socket", LIMIT, async (t) => {
  const dir = join(temporaryFolder("vallow-srv-"), "sessions")
  const server = await serve(t, dir)
  assert.equal(statSync(dir).mode & 0o777, 0o700)
  assert.ok(existsSync(server.path))
  await server.close()
  assert.ok(!existsSync(server.path))
})

test("one connection gets one reply per line, in order, and errors for bad lines", LIMIT, async (t) => {
  const dir = temporaryFolder("vallow-srv-")
  const server = await serve(t, dir)
  const socket = createConnection(server.path)
  t.after(() => socket.destroy())
  const lines = await within(
    5000,
    "three replies",
    new Promise<string[]>((resolve, reject) => {
      let buffer = ""
      socket.setEncoding("utf8")
      socket.on("error", reject)
      socket.on("close", () => reject(new Error(`closed after: ${buffer}`)))
      socket.on("connect", () => socket.write('{"op":"get"}\nnot json\n{"op":"navigate"}\n'))
      socket.on("data", (chunk: string) => {
        buffer += chunk
        const got = buffer.split("\n").filter((l) => l !== "")
        if (got.length === 3) resolve(got)
      })
    }),
  )
  const replies = lines.map((l) => JSON.parse(l))
  assert.equal(replies[0].ok, true)
  assert.equal(replies[0].data.root, "/r")
  assert.deepEqual(replies[1], { ok: false, error: "request is not JSON" })
  assert.deepEqual(replies[2], { ok: false, error: "navigate needs findingId" })
})

test("list skips and removes a socket nobody listens on", LIMIT, async (t) => {
  const dir = temporaryFolder("vallow-srv-")
  const stale = join(dir, "deadbeef.sock")
  // A process killed while listening leaves its socket file behind.
  const child = spawn(
    process.execPath,
    ["-e", `require("node:net").createServer().listen(process.argv[1], () => console.log("up"))`, stale],
    { stdio: ["ignore", "pipe", "inherit"] },
  )
  const exited = new Promise((resolve) => child.once("exit", resolve))
  t.after(() => child.kill("SIGKILL"))
  await within(5000, "child listening", new Promise((resolve) => child.stdout.once("data", resolve)))
  child.kill("SIGKILL")
  await within(5000, "child exit", exited)
  assert.ok(existsSync(stale))
  const live = await serve(t, dir)
  const sessions = await listSessions(dir)
  assert.deepEqual(
    sessions.map((s) => s.id),
    [live.id],
  )
  assert.ok(!existsSync(stale))
})

test("parseRequest rejects missing fields and unknown ops", () => {
  assert.equal(parseRequest('{"op":"note-add","findingId":"x","body":"  "}'), "note-add needs a non-empty body")
  assert.equal(parseRequest('{"op":"drop-tables"}'), "unknown op: drop-tables")
  assert.equal(parseRequest("[]"), "request is not an object")
  assert.deepEqual(parseRequest('{"op":"note-rm","noteId":"agent-1"}'), { op: "note-rm", noteId: "agent-1" })
})

test("audit 18: a session folder another user owns is refused, not read", async () => {
  const dir = temporaryFolder("vallow-srv-")
  const mine = userInfo().uid
  assert.deepEqual(await listSessions(dir), [])
  assert.deepEqual(await listSessions(join(dir, "missing")), [])
  await assert.rejects(listSessions(dir, mine + 1), /belongs to another user/)
  // a link this user owns is fine; one to a folder root owns is not
  symlinkSync(dir, join(dir, "own"))
  symlinkSync("/", join(dir, "root"))
  assert.deepEqual(await listSessions(join(dir, "own")), [])
  await assert.rejects(listSessions(join(dir, "root")), /belongs to another user/)
})
