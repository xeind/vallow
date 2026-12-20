// The session server: one per running Vallow, on a unix socket in the
// user's session directory. It wraps the process's Store; every change goes
// through store.dispatch, so the TUI redraws from the same subscribe() call
// it uses for its own actions.
import { unlinkSync } from "node:fs"
import { createServer, type Socket } from "node:net"
import { join } from "node:path"
import { fixedIds } from "../core/session.ts"
import { rerun, type Store } from "../core/store.ts"
import { panelOf, type Engine, type Finding, type Mark, type Note, type RunState, type Session } from "../core/types.ts"
import { ensurePrivateDir, sessionDir } from "./dir.ts"
import { parseRequest, type SessionReply, type SessionRequest } from "./protocol.ts"

export interface SessionServer {
  id: string
  path: string
  close(): Promise<void>
}

export interface ServerOptions {
  store: Store
  engine: Engine
  /** Engine arguments for `rerun`, the same ones the TUI runs with. */
  args?: string[]
  dir?: string
}

export interface SessionInfo {
  id: string
  pid: number
  root: string
  engine: string
  run: RunState
  findings: number
  notes: number
  marks: number
  fixed: number
  focus: string | null
}

function newId(): string {
  return Math.floor(Math.random() * 0x100000000)
    .toString(16)
    .padStart(8, "0")
}

export async function startSessionServer(opts: ServerOptions): Promise<SessionServer> {
  const dir = opts.dir ?? sessionDir()
  ensurePrivateDir(dir)
  const id = newId()
  const path = join(dir, `${id}.sock`)
  const handle = createHandler(id, opts)
  let sockets: Socket[] = []

  const server = createServer((socket) => {
    sockets.push(socket)
    socket.on("close", () => (sockets = sockets.filter((s) => s !== socket)))
    socket.on("error", () => socket.destroy())
    socket.setEncoding("utf8")
    let buffer = ""
    // Replies go out in request order even when one (rerun) takes a while.
    let queue = Promise.resolve()
    socket.on("data", (chunk: string) => {
      buffer += chunk
      let nl: number
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl)
        buffer = buffer.slice(nl + 1)
        if (line.trim() === "") continue
        queue = queue.then(async () => {
          const reply = await handle(line)
          if (!socket.destroyed) socket.write(JSON.stringify(reply) + "\n")
        })
      }
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(path, () => {
      server.off("error", reject)
      resolve()
    })
  })

  return {
    id,
    path,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy()
        server.close(() => resolve())
        try {
          unlinkSync(path)
        } catch {
          // Already gone: nothing to clean.
        }
      }),
  }
}

function createHandler(id: string, opts: ServerOptions): (line: string) => Promise<SessionReply> {
  const { store, engine } = opts
  const args = opts.args ?? []

  const info = (s: Session): SessionInfo => ({
    id,
    pid: process.pid,
    root: s.root,
    engine: s.engine,
    run: s.run,
    findings: s.result?.findings.length ?? 0,
    notes: s.notes.length,
    marks: s.marks.length,
    fixed: fixedIds(s).length,
    focus: s.focus ?? null,
  })

  const findingById = (s: Session, findingId: string): Finding | undefined =>
    s.result?.findings.find((f) => f.id === findingId)

  async function run(req: SessionRequest): Promise<SessionReply> {
    const s = store.get()
    switch (req.op) {
      case "get":
        return { ok: true, data: info(s), text: formatInfo(info(s)) }
      case "findings": {
        const findings = (s.result?.findings ?? []).map((f) => ({ ...f, panel: panelOf(f) }))
        const data = { run: s.run, focus: s.focus ?? null, fixed: fixedIds(s), findings, notes: s.notes, marks: s.marks }
        return { ok: true, data, text: formatFindings(s) }
      }
      case "navigate": {
        const f = findingById(s, req.findingId)
        if (!f) return { ok: false, error: `no finding ${req.findingId} in the last run` }
        store.dispatch({ type: "focus", findingId: f.id })
        return { ok: true, data: { focus: f.id }, text: `focus: ${f.id} ${where(f)}` }
      }
      case "note-add": {
        const f = findingById(s, req.findingId)
        if (!f) return { ok: false, error: `no finding ${req.findingId} in the last run` }
        const note: Note = {
          id: nextId("agent", s.notes),
          author: "agent",
          findingId: f.id,
          body: req.body,
          createdAt: new Date().toISOString(),
        }
        store.dispatch({ type: "note-added", note })
        return { ok: true, data: note, text: `added ${note.id} on ${f.id} ${where(f)}` }
      }
      case "note-list":
        return { ok: true, data: s.notes, text: formatNotes(s.notes) }
      case "note-rm": {
        if (!s.notes.some((n) => n.id === req.noteId)) return { ok: false, error: `no note ${req.noteId}` }
        store.dispatch({ type: "note-removed", noteId: req.noteId })
        return { ok: true, data: { removed: req.noteId }, text: `removed ${req.noteId}` }
      }
      case "mark-add": {
        const f = findingById(s, req.findingId)
        if (!f) return { ok: false, error: `no finding ${req.findingId} in the last run` }
        const mark: Mark = { id: nextId("mark", s.marks), findingId: f.id, tone: req.tone, createdAt: new Date().toISOString() }
        if (req.label !== undefined) mark.label = req.label
        store.dispatch({ type: "mark-added", mark })
        return { ok: true, data: mark, text: `marked ${mark.id} (${mark.tone}) on ${f.id} ${where(f)}` }
      }
      case "mark-clear": {
        const before = s.marks.length
        store.dispatch(req.findingId === undefined ? { type: "marks-cleared" } : { type: "marks-cleared", findingId: req.findingId })
        const cleared = before - store.get().marks.length
        return { ok: true, data: { cleared }, text: `cleared ${cleared} mark${cleared === 1 ? "" : "s"}` }
      }
      case "rerun": {
        const wasRunning = s.run.state === "running"
        await rerun(store, engine, args)
        const after = info(store.get())
        return { ok: true, data: after, text: wasRunning ? "a run is already in progress" : formatInfo(after) }
      }
    }
  }

  return async (line) => {
    const req = parseRequest(line)
    if (typeof req === "string") return { ok: false, error: req }
    try {
      return await run(req)
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
}

/** agent-1, agent-2, … or mark-1, …: one more than the highest id with that prefix. */
function nextId(prefix: string, items: Array<{ id: string }>): string {
  let max = 0
  for (const item of items) {
    if (!item.id.startsWith(prefix + "-")) continue
    const n = Number(item.id.slice(prefix.length + 1))
    if (Number.isInteger(n)) max = Math.max(max, n)
  }
  return `${prefix}-${max + 1}`
}

function where(f: Finding): string {
  const name = "symbol" in f && f.symbol ? ` ${f.symbol}` : ""
  return `${f.at.path}:${f.at.line}${name}`
}

function runText(r: RunState): string {
  switch (r.state) {
    case "idle":
      return "idle"
    case "running":
      return "running"
    case "done":
      return `done in ${r.durationMs} ms`
    case "failed":
      return `failed: ${r.error}`
  }
}

function formatInfo(i: SessionInfo): string {
  return [
    `Session: ${i.id}`,
    `Repo:    ${i.root}`,
    `Engine:  ${i.engine}`,
    `PID:     ${i.pid}`,
    `Run:     ${runText(i.run)}`,
    `Counts:  ${i.findings} findings, ${i.fixed} fixed, ${i.notes} notes, ${i.marks} marks`,
    `Focus:   ${i.focus ?? "-"}`,
  ].join("\n")
}

function formatFindings(s: Session): string {
  const findings = s.result?.findings ?? []
  if (findings.length === 0) return `no findings (run: ${runText(s.run)})`
  return findings
    .map((f) => {
      const mark = f.id === s.focus ? ">" : " "
      const notes = s.notes.filter((n) => n.findingId === f.id).length
      const noteText = notes > 0 ? `  [${notes} note${notes === 1 ? "" : "s"}]` : ""
      const tones = s.marks.filter((m) => m.findingId === f.id).map((m) => m.tone)
      const markText = tones.length > 0 ? `  {${tones.join(",")}}` : ""
      return `${mark} ${f.id}  ${panelOf(f)}  ${f.rule}  ${where(f)}${noteText}${markText}`
    })
    .join("\n")
}

function formatNotes(notes: Note[]): string {
  if (notes.length === 0) return "no notes"
  return notes.map((n) => `${n.id}  ${n.author}  ${n.findingId}  ${n.body}`).join("\n")
}
