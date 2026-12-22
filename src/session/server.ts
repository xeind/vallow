// The session server: one per running Vallow, on a unix socket in the
// user's session directory. It wraps the process's Store; every change goes
// through store.dispatch, so the TUI redraws from the same subscribe() call
// it uses for its own actions.
import { unlinkSync } from "node:fs"
import { createServer, type Socket } from "node:net"
import { join } from "node:path"
import { cloneDiff, type DiffRow } from "../analysis/clone_diff.ts"
import { newNoteId } from "../core/id.ts"
import { fixedIds, openUserThreads, threadRoot } from "../core/session.ts"
import { rerun, runIdle, type Store } from "../core/store.ts"
import { isDegraded, panelOf, type AuditSummary, type Delegation, type Engine, type Finding, type Mark, type Note, type RunState, type Session } from "../core/types.ts"
import { delegationPrompt, launchAgent, runCommand, vallowCommand, type Launch, type Runner } from "./delegate.ts"
import { ensurePrivateDir, sessionDir } from "./dir.ts"
import { commentsPrompt, listAgentPanes, sendComments, type AgentPane } from "./panes.ts"
import { parseRequest, type SessionReply, type SessionRequest } from "./protocol.ts"

export interface SessionServer {
  id: string
  path: string
  /** Hands findings to pi beside Vallow (or returns the prompt outside Rex) and records the delegation. */
  delegate(findingIds: string[]): Promise<Launch>
  /** The user's own agents in this Rex session, for `A`: ux's Ctx.agents. */
  agents: AgentLink
  close(): Promise<void>
}

export interface AgentLink {
  /** Agent panes in Vallow's Rex session; [] outside Rex. */
  list(): Promise<AgentPane[]>
  /** Types the prompt into the pane and presses enter; rejects when the pane is gone. */
  send(block: string, prompt: string): Promise<void>
  /** The message asking an agent to answer the open comments, for send or the clipboard. */
  prompt(): string
}

export interface ServerOptions {
  store: Store
  engine: Engine
  /** Engine arguments for `rerun`, the same ones the TUI runs with. */
  args?: string[]
  dir?: string
  /** Where REX_BLOCK is read; tests replace it. */
  env?: NodeJS.ProcessEnv
  /** Runs `rex split`, `rex block ls|call|send`; tests replace it. */
  runner?: Runner
  /** How a delegated agent runs this Vallow's CLI; vallowCommand() by default. */
  command?: string
}

export interface SessionInfo {
  id: string
  pid: number
  root: string
  engine: string
  run: RunState
  findings: number
  notes: number
  /** The user's comments no one has resolved: `note list --author user --open`. */
  openComments: number
  marks: number
  fixed: number
  focus: string | null
  /** Set when the run compared a branch with its base. */
  audit: AuditSummary | null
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
  const { handle, delegate } = createHandler(id, opts)
  const env = opts.env ?? process.env
  const runner = opts.runner ?? runCommand
  const agents: AgentLink = {
    list: () => listAgentPanes(env, runner),
    send: (block, prompt) => sendComments(block, prompt, runner),
    prompt: () => {
      const s = opts.store.get()
      return commentsPrompt({ command: opts.command ?? vallowCommand(), sessionId: id, root: s.root, open: openUserThreads(s).length })
    },
  }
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
    delegate,
    agents,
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

interface Handler {
  handle(line: string): Promise<SessionReply>
  delegate(findingIds: string[]): Promise<Launch>
}

function createHandler(id: string, opts: ServerOptions): Handler {
  const { store, engine } = opts
  const args = opts.args ?? []

  async function startDelegation(findingIds: string[]): Promise<{ launch: Launch; delegation: Delegation }> {
    const s = store.get()
    const findings: Finding[] = []
    for (const fid of findingIds) {
      const f = findingById(s, fid)
      if (!f) throw new Error(`no finding ${fid} in the last run`)
      findings.push(f)
    }
    if (findings.length === 0) throw new Error("nothing to delegate")
    for (const f of findings) {
      const held = s.delegations.find((d) => !d.outcome && d.findingIds.includes(f.id))
      if (held) throw new Error(`${f.id} is already handed to ${held.agent} (${held.id}); \`vallow session rerun --delegation ${held.id}\` settles it`)
    }
    const delegationId = nextId("d", s.delegations)
    const prompt = delegationPrompt({ command: opts.command ?? vallowCommand(), root: s.root, sessionId: id, delegationId, findings })
    // Recorded before the agent opens, so a hand-off made meanwhile sees the id and the findings taken.
    const reserved: Delegation = { id: delegationId, findingIds: findings.map((f) => f.id), agent: "pi", pane: null, startedAt: Date.now() }
    store.dispatch({ type: "delegated", delegation: reserved })
    try {
      const launch = await launchAgent(s.root, prompt, opts.env ?? process.env, opts.runner ?? runCommand)
      // The agent may have settled it already: keep that outcome.
      const now = store.get().delegations.find((d) => d.id === delegationId) ?? reserved
      const delegation: Delegation = { ...now, pane: launch.pane }
      store.dispatch({ type: "delegated", delegation })
      return { launch, delegation }
    } catch (e) {
      store.dispatch({ type: "delegation-dropped", id: delegationId })
      throw e
    }
  }
  const delegate = async (findingIds: string[]): Promise<Launch> => (await startDelegation(findingIds)).launch

  const info = (s: Session): SessionInfo => ({
    id,
    pid: process.pid,
    root: s.root,
    engine: s.engine,
    run: s.run,
    findings: s.result?.findings.length ?? 0,
    notes: s.notes.length,
    openComments: openUserThreads(s).length,
    marks: s.marks.length,
    fixed: fixedIds(s).length,
    focus: s.focus ?? null,
    audit: s.result?.audit ?? null,
  })

  const findingById = (s: Session, findingId: string): Finding | undefined =>
    s.result?.findings.find((f) => f.id === findingId)

  async function run(req: SessionRequest): Promise<SessionReply> {
    const s = store.get()
    switch (req.op) {
      case "get":
        return { ok: true, data: info(s), text: formatInfo(info(s)) }
      case "findings": {
        const audit = s.result?.audit
        if (req.introduced && !audit) return { ok: false, error: "--introduced needs an audit run (vallow --base <ref>)" }
        const shown = (s.result?.findings ?? []).filter((f) => !req.introduced || audit?.introduced.includes(f.id))
        const findings = shown.map((f) =>
          audit ? { ...f, panel: panelOf(f), introduced: audit.introduced.includes(f.id) } : { ...f, panel: panelOf(f) },
        )
        const data = {
          run: s.run,
          focus: s.focus ?? null,
          fixed: fixedIds(s),
          audit: audit ?? null,
          findings,
          notes: s.notes,
          marks: s.marks,
          delegations: s.delegations,
        }
        return { ok: true, data, text: formatFindings(s, shown) }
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
          id: newNoteId("agent"),
          author: "agent",
          findingId: f.id,
          body: req.body,
          createdAt: new Date().toISOString(),
        }
        if (req.agentName !== undefined) note.agentName = req.agentName
        store.dispatch({ type: "note-added", note })
        return { ok: true, data: note, text: `added ${note.id} on ${f.id} ${where(f)}` }
      }
      case "note-list": {
        // One entry per thread: its root, filtered, with the replies nested,
        // so an agent answers each thread once.
        const threads = s.notes
          .filter((n) => n.replyTo === undefined && (!req.author || n.author === req.author) && (!req.open || n.resolvedAt === undefined))
          .map((root) => ({ ...root, replies: s.notes.filter((n) => n.id !== root.id && threadRoot(s.notes, n.id)?.id === root.id) }))
        return { ok: true, data: threads, text: formatThreads(s, threads) }
      }
      case "note-reply": {
        const root = threadRoot(s.notes, req.noteId)
        if (!root) return { ok: false, error: `no note ${req.noteId}` }
        // Replies hang off the root, so a thread stays one level deep.
        const note: Note = {
          id: newNoteId("agent"),
          author: "agent",
          findingId: root.findingId,
          body: req.body,
          createdAt: new Date().toISOString(),
          replyTo: root.id,
        }
        if (req.agentName !== undefined) note.agentName = req.agentName
        store.dispatch({ type: "note-added", note })
        return { ok: true, data: note, text: `replied ${note.id} in the thread of ${root.id}` }
      }
      case "note-resolve":
      case "note-reopen": {
        const root = threadRoot(s.notes, req.noteId)
        if (!root) return { ok: false, error: `no note ${req.noteId}` }
        const resolving = req.op === "note-resolve"
        if ((root.resolvedAt !== undefined) === resolving) {
          return { ok: true, data: root, text: `${root.id} is already ${resolving ? "resolved" : "open"}` }
        }
        store.dispatch(
          resolving ? { type: "note-resolved", noteId: root.id, at: new Date().toISOString() } : { type: "note-reopened", noteId: root.id },
        )
        const after = store.get().notes.find((n) => n.id === root.id) ?? root
        return { ok: true, data: after, text: `${resolving ? "resolved" : "reopened"} ${root.id}` }
      }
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
      case "compare": {
        const f = findingById(s, req.findingId)
        if (!f) return { ok: false, error: `no finding ${req.findingId} in the last run` }
        if (f.type !== "clone") return { ok: false, error: `${f.id} is not a clone (${f.rule})` }
        const a = f.instances[req.left - 1]
        const b = f.instances[req.right - 1]
        if (!a || !b || req.left === req.right)
          return { ok: false, error: `pick two different instances from 1 to ${f.instances.length}` }
        const rows = await cloneDiff(s.root, a, b)
        const differs = rows.filter((r) => r.kind !== "same").length
        const title = `${a.path}:${a.line} ↔ ${b.path}:${b.line} · ${differs} line${differs === 1 ? "" : "s"} differ${differs === 1 ? "s" : ""}`
        const data = { findingId: f.id, instances: f.instances.length, left: a, right: b, differs, rows }
        return { ok: true, data, text: [title, ...rows.map(diffRowText)].join("\n") }
      }
      case "rerun": {
        if (req.delegation !== undefined) {
          const d = s.delegations.find((x) => x.id === req.delegation)
          if (!d) return { ok: false, error: `no delegation ${req.delegation}` }
          if (d.outcome) return { ok: false, error: `${d.id} is already settled` }
          // A run already going may predate the agent's edits: wait it out, then run.
          // Another caller may have waited too and started first, so look again.
          while (store.get().run.state === "running") await runIdle(store)
          await rerun(store, engine, args)
          const run = store.get().run
          if (run.state !== "done") return { ok: false, error: `run ${run.state}${run.state === "failed" ? `: ${run.error}` : ""}; ${d.id} stays open` }
          // core settles nothing on a degraded run: findings that vanished may only be unparsed.
          const result = store.get().result
          if (result && isDegraded(result)) {
            const why = (result.diagnostics ?? []).filter((x) => x.degradesAnalysis).map((x) => x.message).join("; ")
            return { ok: false, error: `analysis incomplete (${why}); ${d.id} stays open` }
          }
          store.dispatch({ type: "delegation-settled", id: d.id, at: Date.now() })
          const settled = store.get().delegations.find((x) => x.id === d.id)
          const outcome = settled?.outcome ?? { at: 0, fixed: [], remaining: d.findingIds }
          const text = `${d.id}: fixed ${outcome.fixed.join(", ") || "none"}; remaining ${outcome.remaining.join(", ") || "none"}`
          return { ok: true, data: { ...info(store.get()), delegation: settled ?? d }, text }
        }
        const wasRunning = s.run.state === "running"
        await rerun(store, engine, args)
        const after = info(store.get())
        return { ok: true, data: after, text: wasRunning ? "a run is already in progress" : formatInfo(after) }
      }
      case "delegate": {
        const { launch, delegation } = await startDelegation(req.findingIds)
        const text = launch.pane !== null ? `${delegation.id} handed to pi in ${launch.pane}` : launch.prompt
        return { ok: true, data: { delegation, ...launch }, text }
      }
    }
  }

  const handle = async (line: string): Promise<SessionReply> => {
    const req = parseRequest(line)
    if (typeof req === "string") return { ok: false, error: req }
    try {
      return await run(req)
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  return { handle, delegate }
}

/** d-1, d-2, … or mark-1, …: one more than the highest id with that prefix. */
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

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`

function formatInfo(i: SessionInfo): string {
  return [
    `Session: ${i.id}`,
    `Repo:    ${i.root}`,
    `Engine:  ${i.engine}`,
    `PID:     ${i.pid}`,
    `Run:     ${runText(i.run)}`,
    `Counts:  ${i.findings} findings, ${i.fixed} fixed, ${count(i.notes, "note")} (${count(i.openComments, "open comment")}), ${count(i.marks, "mark")}`,
    `Focus:   ${i.focus ?? "-"}`,
    ...(i.audit ? [`Audit:   ${auditText(i.audit)}`] : []),
  ].join("\n")
}

/** One diff row as text: "  " same, "~ " changed (left → right), "- " left only, "+ " right only. */
function diffRowText(r: DiffRow): string {
  const l = r.left ? `${r.left.line}: ${r.left.text}` : ""
  const rt = r.right ? `${r.right.line}: ${r.right.text}` : ""
  switch (r.kind) {
    case "same":
      return `  ${l}`
    case "changed":
      return `~ ${l}\n  → ${rt}`
    case "left":
      return `- ${l}`
    case "right":
      return `+ ${rt}`
  }
}

function auditText(a: AuditSummary): string {
  return `vs ${a.base} · ${a.verdict} · ${a.introduced.length} introduced · ${a.changedFiles} files`
}

function formatFindings(s: Session, findings: Finding[]): string {
  const audit = s.result?.audit
  const head = audit ? [auditText(audit)] : []
  if (findings.length === 0) return [...head, `no findings (run: ${runText(s.run)})`].join("\n")
  const rows = findings.map((f) => {
      const mark = f.id === s.focus ? ">" : " "
      const added = audit ? (audit.introduced.includes(f.id) ? "+ " : "  ") : ""
      const notes = s.notes.filter((n) => n.findingId === f.id).length
      const noteText = notes > 0 ? `  [${notes} note${notes === 1 ? "" : "s"}]` : ""
      const tones = s.marks.filter((m) => m.findingId === f.id).map((m) => m.tone)
      const markText = tones.length > 0 ? `  {${tones.join(",")}}` : ""
      return `${mark} ${added}${f.id}  ${panelOf(f)}  ${f.rule}  ${where(f)}${noteText}${markText}`
    })
  return [...head, ...rows].join("\n")
}

const writer = (n: Note): string => n.agentName ?? n.author

function formatThreads(s: Session, threads: Array<Note & { replies: Note[] }>): string {
  if (threads.length === 0) return "no notes"
  return threads
    .map((t) => {
      const f = s.result?.findings.find((x) => x.id === t.findingId)
      const head = `${t.id}  ${writer(t)}  ${t.findingId}${f ? ` ${where(f)}` : ""}  ${t.resolvedAt === undefined ? "open" : "resolved"}`
      const replies = t.replies.flatMap((r) => [`  ↳ ${r.id}  ${writer(r)}`, ...r.body.split("\n").map((l) => `      ${l}`)])
      return [head, ...t.body.split("\n").map((l) => `    ${l}`), ...replies].join("\n")
    })
    .join("\n")
}
