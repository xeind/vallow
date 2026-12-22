// Every key Vallow takes is one row of `commands`. handleKey routes keys
// through it; help and the footer read it, so the three cannot drift.
// User keybindings replace a command's keys by id (bindCommands).
import { spawn, spawnSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import { relative, resolve } from "node:path"
import type { Key } from "tui"
import { newNoteId } from "../core/id.ts"
import { fixedIds, openUserThreads, threadRoot } from "../core/session.ts"
import { rerun, runIdle } from "../core/store.ts"
import type { Store } from "../core/store.ts"
import { isDegraded, panelOf, type Engine, type Finding, type Location, type Note, type Panel, type Session } from "../core/types.ts"
import { runCommand as runProcess, splitBlockId, type Launch, type Runner } from "../session/delegate.ts"
import { diffLaunch } from "./flows/diff.ts"
import { loadState, updateState } from "../config/state.ts"
import { rememberView } from "./flows/remember.ts"
import { editorLaunch, type EditorLaunch } from "./flows/editor.ts"
import { suppressEdit } from "../engines/suppress.ts"
import { removeSuppression, revertConfigEdit, revertEdits, writeConfigEdit, writeEdits, writeSuppression } from "./flows/suppress.ts"
import { ignoreEdit, readConfig } from "../engines/ignore.ts"
import type { FixPreview, IgnoreScope } from "../engines/types.ts"
import { watchTree } from "./flows/watch.ts"
import { isText, keyLabel, matchesKey, steps } from "./keys.ts"
import {
  PANELS,
  comparedCopies,
  groupsOf,
  pairsOf,
  rowsOf,
  selectedIndex,
  selectedNote,
  selectedRow,
  threadNotes,
  goneThreads,
  type AgentEntry,
  type AgentPane,
  type IgnoreOption,
  type Place,
  type Row,
  type Toast,
  type ViewState,
} from "./state.ts"

/** What commands need from the running app; ui's app.ts provides it. */
export interface AppControl {
  quit(): void
  /** Puts text on the clipboard (frame.copy). */
  copy(text: string): void
  /** Rows the focused list shows: the page for ctrl+d and ctrl+u. */
  listRows(): number
  /** How far the help overlay can scroll: its rows minus the rows it shows. Absent: helpEntries().length. */
  helpMaxScroll?(): number
  /** Stops drawing, runs fn with the terminal, then draws again. */
  handOff(fn: () => void): Promise<void>
}

export interface Ctx {
  store: Store
  /** The current ViewState: a getter, so a command sees its own setView. */
  readonly view: ViewState
  setView(v: ViewState): void
  engine: Engine
  app: AppControl
  /** Engine arguments for re-runs, e.g. ["--production"]. */
  args?: string[]
  /** The fallow command (--fallow), asked which config it reads; `fallow` when absent. */
  fallow?: string
  /** The table in effect, after user keybindings; `commands` when absent. */
  commands?: readonly Command[]
  /**
   * Hands findings to a coding agent (agent-api's delegate): opens it beside
   * Vallow and returns its pane, or returns the prompt outside Rex. p and P
   * are off without it.
   */
  delegate?: (findingIds: string[]) => Promise<Launch>
  /** look's themes, in picker order (terminal, dark, light). T is off without them. */
  themes?: {
    names(): readonly string[]
    current(): string
    set(name: string): void
    /** config.json's `theme`, which wins over a T pick on the next start. */
    pinned?: string
  }
  /** state.json (statePath()); quit saves the project's view there. Absent: nothing is saved. */
  statePath?: string
  /** Runs a command and returns its stdout (rex block close, rex split --json); agent-api's runCommand when absent. */
  runCommand?: Runner
  /**
   * agent-api's link to agents already running in this Rex session: A lists
   * them and sends the open comments to one. A is off without it.
   */
  agents?: {
    list(): Promise<AgentPane[]>
    send(block: string, prompt: string): Promise<void>
    prompt(session: Session): string
  }
  /** engine's fixPreview on this root, given the last result's findings; the menu's x is off without it. */
  fixPreview?: (findings: readonly Finding[]) => Promise<FixPreview>
  /** Runs an editor, diff or pager; `launch` when absent. Tests record the command instead. */
  launch?: (l: EditorLaunch, cwd: string) => Promise<Error | undefined>
}

/** Where keys go: an open filter, overlay or menu takes them before the panels. */
export type Mode = "normal" | "filter" | "menu" | "help" | "palette" | "themes" | "composer" | "agents" | "thread" | "ignore" | "confirm" | "fix"

/** Modes where a printable key is the user's text. */
export const typesText = (m: Mode): boolean => m === "filter" || m === "palette" || m === "composer"

export type CommandGroup = "Panels" | "Move" | "Finding" | "View" | "App"

export interface Command {
  id: string
  keys: readonly string[]
  /** What help and the footer call it; a function when it depends on the state. */
  label: string | ((ctx: Ctx) => string)
  group: CommandGroup
  modes: readonly Mode[]
  /** Footer position, lowest first. Absent: help only. */
  footer?: number
  /** Whether an agent in `vallow mcp` may press it: "safe" changes only the view. */
  agent: "safe" | { refused: string }
  enabled(ctx: Ctx): boolean
  run(ctx: Ctx): void | Promise<void>
}

export function modeOf(v: ViewState): Mode {
  if (v.confirm) return "confirm"
  if (v.filter.editing) return "filter"
  if (v.overlay === "help") return "help"
  if (v.overlay === "menu") return "menu"
  if (v.overlay === "palette") return "palette"
  if (v.overlay === "themes") return "themes"
  if (v.overlay === "composer") return "composer"
  if (v.overlay === "agents") return "agents"
  if (v.overlay === "ignore") return "ignore"
  if (v.overlay === "fix") return "fix"
  if (v.thread) return "thread"
  return "normal"
}

const PREVIEW_STEP = 8
const TOAST_LIMIT = 5
let toastSeq = 0
const watchers = new WeakMap<Store, () => void>()

function update(ctx: Ctx, f: (v: ViewState) => ViewState): void {
  ctx.setView(f(ctx.view))
}

export function toast(ctx: Ctx, text: string, tone: Toast["tone"] = "info"): void {
  const t: Toast = { id: ++toastSeq, text, tone, at: Date.now() }
  update(ctx, (v) => ({ ...v, toasts: [...v.toasts, t].slice(-TOAST_LIMIT) }))
}

const always = () => true
const hasSelection = (ctx: Ctx) => selectedRow(ctx.store.get(), ctx.view) !== undefined

function focusPanel(ctx: Ctx, panel: Panel): void {
  update(ctx, (v) => ({ ...v, panel, filter: { text: "", editing: false }, previewScroll: 0 }))
}

function stepPanel(ctx: Ctx, delta: number): void {
  const i = PANELS.indexOf(ctx.view.panel)
  focusPanel(ctx, PANELS[(i + delta + PANELS.length) % PANELS.length] ?? "dead-code")
}

function stepGroup(ctx: Ctx, delta: number): void {
  const v = ctx.view
  const n = groupsOf(ctx.store.get(), v.panel).length
  const cur = v.panels[v.panel]
  const group = Math.max(0, Math.min(Math.min(cur.group, n - 1) + delta, n - 1))
  const next = group === cur.group ? cur : { group, cursor: 0, offset: 0 }
  ctx.setView({ ...v, panels: { ...v.panels, [v.panel]: next }, previewScroll: 0 })
}

/** Moves the cursor to row `to`, clamped, and scrolls the list to keep it in view. */
function moveTo(ctx: Ctx, to: number): void {
  const v = ctx.view
  const n = rowsOf(ctx.store.get(), v).length
  if (n === 0) return
  const cursor = Math.max(0, Math.min(to, n - 1))
  const page = Math.max(1, ctx.app.listRows())
  const cur = v.panels[v.panel]
  const offset = Math.min(Math.max(cur.offset, cursor - page + 1), cursor)
  ctx.setView({ ...v, panels: { ...v.panels, [v.panel]: { ...cur, cursor, offset } }, previewScroll: 0 })
}

const moveBy = (ctx: Ctx, delta: number) => moveTo(ctx, selectedIndex(ctx.store.get(), ctx.view) + delta)
const halfPage = (ctx: Ctx) => Math.max(1, Math.floor(ctx.app.listRows() / 2))

/** Keeps the cursor on a row that exists after the visible rows changed. */
function clampCursor(ctx: Ctx): void {
  const v = ctx.view
  const cursor = selectedIndex(ctx.store.get(), v)
  const cur = v.panels[v.panel]
  ctx.setView({ ...v, panels: { ...v.panels, [v.panel]: { ...cur, cursor, offset: Math.min(cur.offset, cursor) } } })
}

function absPath(ctx: Ctx, at: Location): string {
  return resolve(ctx.store.get().root, at.path)
}

function selectedClone(ctx: Ctx) {
  const f = selectedRow(ctx.store.get(), ctx.view)?.finding
  return f?.type === "clone" ? f : undefined
}

function toggleFold(ctx: Ctx): void {
  const f = selectedClone(ctx)
  if (!f) return
  const open = ctx.view.expanded.includes(f.id)
  const onChild = selectedRow(ctx.store.get(), ctx.view)?.depth === 1
  update(ctx, (v) => ({
    ...v,
    expanded: open ? v.expanded.filter((id) => id !== f.id) : [...v.expanded, f.id],
    previewScroll: 0,
  }))
  if (open && onChild) {
    // The cursor sat on a location that is now hidden: land on its clone.
    moveTo(ctx, rowsOf(ctx.store.get(), ctx.view).findIndex((r) => r.finding.id === f.id && r.depth === 0))
  }
  clampCursor(ctx)
}

function toggleCompare(ctx: Ctx): void {
  const f = selectedClone(ctx)
  if (!f) return
  const on = ctx.view.compare?.findingId === f.id
  update(ctx, (v) => ({ ...v, compare: on ? undefined : { findingId: f.id, pair: 0 }, previewScroll: 0 }))
}

const comparing = (ctx: Ctx) => comparedCopies(ctx.store.get(), ctx.view) !== undefined

/** Steps to the next or previous pair of copies, wrapping; only clones with 3+ copies have more than one. */
function stepPair(ctx: Ctx, delta: number): void {
  const f = selectedClone(ctx)
  const cmp = ctx.view.compare
  if (!f || !cmp) return
  const n = pairsOf(f.instances.length).length
  update(ctx, (v) => ({ ...v, compare: { ...cmp, pair: (cmp.pair + delta + n) % n }, previewScroll: 0 }))
}

function scrollPreview(ctx: Ctx, delta: number): void {
  const row = selectedRow(ctx.store.get(), ctx.view)
  if (!row) return
  const base = Math.max(row.at.line, 1)
  let lineCount = Infinity
  try {
    lineCount = readFileSync(absPath(ctx, row.at), "utf8").split("\n").length
  } catch {
    // Unreadable file: scroll without an end; the preview shows the error.
  }
  const next = Math.max(1 - base, Math.min(ctx.view.previewScroll + delta, lineCount - base))
  update(ctx, (v) => ({ ...v, previewScroll: next }))
}

const running = (ctx: Ctx) => ctx.store.get().run.state === "running"

/**
 * Re-runs the engine and says how it went: the time and the change in
 * findings. `lead` replaces that change for a run after Vallow's own edit
 * (a suppression is not a fix), so the toast says what happened and how to undo it.
 * "Fixed" comes from core's fixedIds, which leaves out suppressions and degraded runs.
 * A run already going may have read the project before the edit that asks for
 * this one, so it is waited out first.
 */
export async function runEngine(ctx: Ctx, lead?: string): Promise<void> {
  if (running(ctx)) await runIdle(ctx.store)
  const prev = ctx.store.get()
  const fixedBefore = new Set(fixedIds(prev))
  const idsBefore = prev.result && !isDegraded(prev.result) ? new Set(prev.result.findings.map((f) => f.id)) : undefined
  const hadRows = rowsOf(ctx.store.get(), ctx.view).length > 0
  // Another caller that waited too may have started the next run: it covers both.
  if (running(ctx)) await runIdle(ctx.store)
  else await rerun(ctx.store, ctx.engine, ctx.args ?? [])
  const s = ctx.store.get()
  if (s.run.state === "failed") return toast(ctx, s.run.error, "error")
  if (s.run.state !== "done") return
  clampCursor(ctx)
  if (hadRows && rowsOf(s, ctx.view).length === 0) focusNextWithRows(ctx)
  if (lead) return toast(ctx, `${lead} · checked in ${s.run.durationMs}ms`)
  const head = `refreshed in ${s.run.durationMs}ms`
  if (!s.result || isDegraded(s.result)) return toast(ctx, `${head} · analysis incomplete`)
  const fixed = fixedIds(s).filter((id) => !fixedBefore.has(id)).length
  const added = idsBefore ? s.result.findings.filter((f) => !idsBefore.has(f.id)).length : 0
  const parts = [head, ...(fixed ? [`${fixed} fixed`] : []), ...(added ? [`${added} new`] : [])]
  toast(ctx, parts.join(" · "), fixed > 0 ? "success" : "info")
}

/** The run emptied the focused panel (its last finding fixed): go to the next one with findings. */
function focusNextWithRows(ctx: Ctx): void {
  const s = ctx.store.get()
  const i = PANELS.indexOf(ctx.view.panel)
  for (let k = 1; k < PANELS.length; k++) {
    const panel = PANELS[(i + k) % PANELS.length]
    if (panel && rowsOf(s, { ...ctx.view, panel }, panel).length > 0) return focusPanel(ctx, panel)
  }
}

/** Starts a program in `cwd`: detached, or with the terminal handed over until it exits. */
export async function launch(ctx: Ctx, l: EditorLaunch, cwd: string): Promise<Error | undefined> {
  const [program, ...args] = l.argv
  if (!l.takesTerminal) {
    const child = spawn(program, args, { cwd, detached: true, stdio: "ignore" })
    return new Promise((done) => {
      child.on("error", done)
      child.on("spawn", () => (child.unref(), done(undefined)))
    })
  }
  let error: Error | undefined
  await ctx.app.handOff(() => {
    error = spawnSync(program, args, { cwd, stdio: "inherit" }).error
  })
  return error
}

const launchOf = (ctx: Ctx) => ctx.launch ?? ((l: EditorLaunch, cwd: string) => launch(ctx, l, cwd))

async function openSelected(ctx: Ctx): Promise<void> {
  const row = selectedRow(ctx.store.get(), ctx.view)
  if (!row) return
  const l = editorLaunch(process.env["EDITOR"] ?? "vi", absPath(ctx, row.at), row.at.line)
  const error = await launchOf(ctx)(l, ctx.store.get().root)
  if (error) return toast(ctx, `editor: ${error.message}`, "error")
  // The user just left a terminal editor: check their fix.
  if (l.takesTerminal) await runEngine(ctx)
}

/** Those of `ids` no agent holds; says so when that leaves none. */
function freeFindings(ctx: Ctx, ids: readonly string[]): string[] {
  // A second pi on a finding the first is still fixing would fight over the same lines.
  const working = new Set(ctx.store.get().delegations.filter((d) => !d.outcome).flatMap((d) => d.findingIds))
  const free = ids.filter((id) => !working.has(id))
  if (free.length === 0 && ids.length > 0) toast(ctx, ids.length === 1 ? "pi is already on it" : "pi is already on all of them")
  return free
}

/** P: a long list to a paid agent is one slip away, so it asks first. */
function askDelegate(ctx: Ctx): void {
  const findingIds = freeFindings(ctx, listedIds(ctx))
  if (findingIds.length === 0) return
  update(ctx, (v) => ({ ...v, confirm: { kind: "delegate", findingIds } }))
  toast(ctx, `send ${findingIds.length === 1 ? "1 finding" : `${findingIds.length} findings`} to a paid agent?`)
}

async function delegateConfirmed(ctx: Ctx): Promise<void> {
  const c = ctx.view.confirm
  update(ctx, (v) => ({ ...v, confirm: undefined }))
  if (c?.kind !== "delegate") return
  toast(ctx, "opening pi")
  await delegateFindings(ctx, c.findingIds)
}

/** `more` ends the toast that says what went out. */
async function delegateFindings(ctx: Ctx, wanted: readonly string[], more = ""): Promise<void> {
  if (!ctx.delegate) return
  const ids = freeFindings(ctx, wanted)
  if (ids.length === 0) return
  const what = ids.length === 1 ? "1 finding" : `${ids.length} findings`
  const r = await ctx.delegate(ids)
  if (r.pane !== null) return toast(ctx, `pi is working on ${what}${more}`)
  ctx.app.copy(r.prompt)
  toast(ctx, `not in Rex: copied the prompt for ${what}${more}`)
}

// The comment loop (wave3-comments.md): m writes, t enters a thread, A sends.

function openComposer(ctx: Ctx, findingId: string, replyTo?: string): void {
  const text = ctx.view.drafts[replyTo ?? findingId] ?? ""
  update(ctx, (v) => ({ ...v, overlay: "composer", composer: { findingId, ...(replyTo ? { replyTo } : {}), text } }))
}

function commentTarget(ctx: Ctx): string | undefined {
  return ctx.view.thread?.findingId ?? selectedRow(ctx.store.get(), ctx.view)?.finding.id
}

function typeComment(ctx: Ctx, text: string): void {
  update(ctx, (v) => (v.composer ? { ...v, composer: { ...v.composer, text } } : v))
}

function withoutDraft(v: ViewState, key: string): ViewState["drafts"] {
  const { [key]: _, ...rest } = v.drafts
  return rest
}

function saveComment(ctx: Ctx): void {
  const c = ctx.view.composer
  if (!c) return
  const key = c.replyTo ?? c.findingId
  const body = c.text.trim()
  update(ctx, (v) => ({ ...v, overlay: undefined, composer: undefined, drafts: withoutDraft(v, key) }))
  if (!body) return
  const note = {
    id: newNoteId("user"),
    author: "user" as const,
    findingId: c.findingId,
    body,
    createdAt: new Date().toISOString(),
    ...(c.replyTo ? { replyTo: c.replyTo } : {}),
  }
  ctx.store.dispatch({ type: "note-added", note })
  if (ctx.view.thread) {
    const at = threadNotes(ctx.store.get(), ctx.view, ctx.view.thread.findingId).findIndex((x) => x.id === note.id)
    update(ctx, (v) => (v.thread ? { ...v, thread: { ...v.thread, index: Math.max(0, at) } } : v))
  }
  toast(ctx, ctx.agents ? `${c.replyTo ? "reply" : "comment"} saved · A sends it to your agent` : `${c.replyTo ? "reply" : "comment"} saved`)
}

/** esc: close the composer and keep what was typed for next time. */
function keepDraft(ctx: Ctx): void {
  const c = ctx.view.composer
  if (!c) return
  const key = c.replyTo ?? c.findingId
  update(ctx, (v) => ({
    ...v,
    overlay: undefined,
    composer: undefined,
    drafts: c.text.trim() ? { ...v.drafts, [key]: c.text } : withoutDraft(v, key),
  }))
}

const threadLength = (ctx: Ctx) => (ctx.view.thread ? threadNotes(ctx.store.get(), ctx.view, ctx.view.thread.findingId).length : 0)

function openThread(ctx: Ctx): void {
  const id = selectedRow(ctx.store.get(), ctx.view)?.finding.id
  if (id) update(ctx, (v) => ({ ...v, thread: { findingId: id, index: 0 } }))
}

function stepNote(ctx: Ctx, delta: number): void {
  const t = ctx.view.thread
  if (!t) return
  const s = ctx.store.get()
  const n = threadLength(ctx)
  const next = t.index + delta
  // Threads on fixed findings read as one list: past either end, step to the next finding's.
  const gone = goneThreads(s, ctx.view)
  const at = gone.indexOf(t.findingId)
  const over = gone[at + Math.sign(delta)]
  if (at >= 0 && (next < 0 || next >= n) && over !== undefined) {
    const index = next < 0 ? threadNotes(s, ctx.view, over).length - 1 : 0
    return update(ctx, (v) => ({ ...v, thread: { findingId: over, index } }))
  }
  update(ctx, (v) => ({ ...v, thread: { ...t, index: Math.max(0, Math.min(next, n - 1)) } }))
}

/** t on a row without comments, or `:`: the threads on findings that left the result. */
function openGone(ctx: Ctx): void {
  const first = goneThreads(ctx.store.get(), ctx.view)[0]
  if (first !== undefined) update(ctx, (v) => ({ ...v, thread: { findingId: first, index: 0 } }))
}

/** The note and every reply under it: what note-removed takes away. */
function subtree(notes: readonly Note[], rootId: string): Note[] {
  const ids = new Set([rootId])
  for (let grew = true; grew; ) {
    grew = false
    for (const n of notes) if (n.replyTo !== undefined && ids.has(n.replyTo) && !ids.has(n.id)) (ids.add(n.id), (grew = true))
  }
  return notes.filter((n) => ids.has(n.id))
}

/** x: a note with replies asks first (review-4 E3); u brings any delete back. */
function askDelete(ctx: Ctx): void {
  const note = selectedNote(ctx.store.get(), ctx.view)
  if (!note || note.author !== "user") return
  const replies = subtree(ctx.store.get().notes, note.id).length - 1
  if (replies === 0) return deleteNote(ctx, note.id)
  update(ctx, (v) => ({ ...v, confirm: { kind: "delete", noteId: note.id } }))
  toast(ctx, `delete this comment and its ${replies === 1 ? "reply" : `${replies} replies`}? y delete · esc keep`)
}

function deleteNote(ctx: Ctx, noteId: string): void {
  const notes = subtree(ctx.store.get().notes, noteId)
  update(ctx, (v) => ({ ...v, confirm: undefined }))
  if (notes.length === 0) return
  ctx.store.dispatch({ type: "note-removed", noteId })
  update(ctx, (v) => ({ ...v, undo: [...v.undo, { kind: "notes", notes }] }))
  const n = threadLength(ctx)
  update(ctx, (v) => (!v.thread ? v : n === 0 ? { ...v, thread: undefined } : { ...v, thread: { ...v.thread, index: Math.min(v.thread.index, n - 1) } }))
  toast(ctx, `${notes.length === 1 ? "deleted" : `deleted with ${notes.length - 1} ${notes.length === 2 ? "reply" : "replies"}`} · u undo`)
}

const threadOf = (ctx: Ctx) => {
  const note = selectedNote(ctx.store.get(), ctx.view)
  return note ? threadRoot(ctx.store.get().notes, note.id) : undefined
}

function toggleResolved(ctx: Ctx): void {
  const root = threadOf(ctx)
  if (!root) return
  if (root.resolvedAt) ctx.store.dispatch({ type: "note-reopened", noteId: root.id })
  else ctx.store.dispatch({ type: "note-resolved", noteId: root.id, at: new Date().toISOString() })
}

/** The thread R acts on from the list: the row's oldest open one, else its newest resolved one. */
function rowThread(ctx: Ctx): Note | undefined {
  const s = ctx.store.get()
  const id = selectedRow(s, ctx.view)?.finding.id
  if (id === undefined) return undefined
  const roots = threadNotes(s, ctx.view, id).filter((n) => n.replyTo === undefined)
  return roots.find((n) => !n.resolvedAt) ?? roots.at(-1)
}

function resolveRow(ctx: Ctx): void {
  const root = rowThread(ctx)
  if (!root) return
  const first = root.body.split("\n")[0] ?? ""
  if (root.resolvedAt) ctx.store.dispatch({ type: "note-reopened", noteId: root.id })
  else ctx.store.dispatch({ type: "note-resolved", noteId: root.id, at: new Date().toISOString() })
  toast(ctx, `${root.resolvedAt ? "reopened" : "resolved"} “${first}” · R ${root.resolvedAt ? "resolves" : "reopens"} it`)
}

const hasOpenComments = (ctx: Ctx) => openUserThreads(ctx.store.get()).length > 0

function paneDetail(p: AgentPane, here: boolean): string {
  if (p.input === "draft") return `${p.agent} · unsent draft`
  if (p.state === "working") return `${p.agent} · working`
  return here ? `${p.agent} · this project` : p.agent
}

/** A: opens at once, panes join when listed. It never starts on a pane it was not sent to before (review-3 D2). */
function openAgents(ctx: Ctx): Promise<void> | void {
  const agents = ctx.agents
  if (!agents) return
  const fixed: AgentEntry[] = [
    ...(ctx.delegate ? [{ kind: "new-pi" as const, label: "new pi beside vallow", detail: "new" }] : []),
    { kind: "copy", label: "copy prompt", detail: "copy" },
  ]
  update(ctx, (v) => ({ ...v, overlay: "agents", agentPicker: { index: 0, entries: fixed, loading: true } }))
  const root = ctx.store.get().root
  const remembered = ctx.statePath ? loadState(ctx.statePath).agentPanes?.[root] : undefined
  return agents
    .list()
    .catch(() => [])
    .then((panes) => {
      if (ctx.view.overlay !== "agents") return
      const inProject = (p: AgentPane) => p.cwd !== undefined && (p.cwd === root || p.cwd.startsWith(`${root}/`))
      const ordered = [...panes.filter(inProject), ...panes.filter((p) => !inProject(p))]
      const entries: AgentEntry[] = [...ordered.map((p) => ({ kind: "pane" as const, ...p, detail: paneDetail(p, inProject(p)) })), ...fixed]
      const last = entries.findIndex((e) => e.kind === "pane" && e.block === remembered && e.input !== "draft")
      const index = last >= 0 ? last : entries.findIndex((e) => e.kind !== "pane")
      update(ctx, (v) => ({
        ...v,
        agentPicker: { index, entries, loading: false, ...(last >= 0 && remembered ? { remembered } : {}) },
      }))
    })
}

function stepAgent(ctx: Ctx, delta: number): void {
  const n = ctx.view.agentPicker.entries.length
  if (n === 0) return
  update(ctx, (v) => ({ ...v, agentPicker: { ...v.agentPicker, index: (v.agentPicker.index + delta + n) % n } }))
}

async function sendComments(ctx: Ctx): Promise<void> {
  const entry = ctx.view.agentPicker.entries[ctx.view.agentPicker.index]
  update(ctx, (v) => ({ ...v, overlay: undefined }))
  const agents = ctx.agents
  if (!entry || !agents) return
  const s = ctx.store.get()
  const open = openUserThreads(s)
  const what = open.length === 1 ? "1 open comment" : `${open.length} open comments`
  if (entry.kind === "copy") {
    ctx.app.copy(agents.prompt(s))
    return toast(ctx, `copied the prompt for ${what}`)
  }
  if (entry.kind === "new-pi") {
    const live = new Set(s.result?.findings.map((f) => f.id))
    const ids = [...new Set(open.map((n) => n.findingId))]
    const here = ids.filter((id) => live.has(id))
    if (here.length === 0) return toast(ctx, "every open comment is on a finding that is gone", "error")
    return delegateFindings(ctx, here, here.length < ids.length ? ` · left out ${ids.length - here.length} gone` : "")
  }
  // Sent text joins whatever the agent's input holds; the user's draft is theirs (review-3 D5).
  if (entry.input === "draft") return toast(ctx, `${entry.label} has an unsent draft: send or clear it there, then A`, "error")
  try {
    await agents.send(entry.block, agents.prompt(s))
  } catch (e) {
    return toast(ctx, `send to ${entry.label}: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  if (ctx.statePath) {
    try {
      updateState(ctx.statePath, (st) => ({ ...st, agentPanes: { ...st.agentPanes, [s.root]: entry.block } }))
    } catch {
      // Sending worked; remembering the pane is a convenience.
    }
  }
  toast(ctx, `sent ${what} to ${entry.agent} · ${entry.label}`, "success")
}

/** Every finding the focused list shows now, once each: what P hands over. */
function listedIds(ctx: Ctx): string[] {
  return [...new Set(rowsOf(ctx.store.get(), ctx.view).map((r) => r.finding.id))]
}

async function diffSelected(ctx: Ctx): Promise<void> {
  const s = ctx.store.get()
  const row = selectedRow(s, ctx.view)
  const base = s.result?.audit?.base
  if (!row || !base) return
  const path = relative(s.root, absPath(ctx, row.at))
  const env = { REX_BLOCK: process.env["REX_BLOCK"], PAGER: process.env["PAGER"] }
  const l = diffLaunch(env, s.root, base, path)
  if (!env.REX_BLOCK) {
    const error = await launchOf(ctx)(l, s.root)
    if (error) toast(ctx, `diff: ${error.message}`, "error")
    return
  }
  // One diff pane: close the one the last d opened (it may be gone already), then open the next.
  const run = ctx.runCommand ?? runProcess
  const old = diffPanes.get(ctx.store)
  if (old) await run(["rex", "block", "close", old]).catch(() => "")
  try {
    diffPanes.set(ctx.store, splitBlockId(await run(l.argv)))
  } catch (e) {
    diffPanes.delete(ctx.store)
    toast(ctx, `diff: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
}

const diffPanes = new WeakMap<Store, string>()

/** The row as the last run reports it: the same finding, and for a clone's location the same copy. */
function currentRow(ctx: Ctx, row: Row): Row | undefined {
  const finding = ctx.store.get().result?.findings.find((f) => f.id === row.finding.id)
  if (!finding) return undefined
  if (row.depth === 0 || row.finding.type !== "clone" || finding.type !== "clone") return { ...row, finding, at: finding.at }
  const at = finding.instances[row.finding.instances.indexOf(row.at)]
  return at?.path === row.at.path ? { ...row, finding, at } : undefined
}

async function suppressSelected(ctx: Ctx): Promise<void> {
  const picked = selectedRow(ctx.store.get(), ctx.view)
  if (!picked) return
  // A run going on may follow an edit that moved this finding's line: use the line it reports.
  if (running(ctx)) toast(ctx, "suppress: waiting for the run to finish")
  while (running(ctx)) await runIdle(ctx.store)
  const row = currentRow(ctx, picked)
  if (!row) return toast(ctx, "suppress: the last run no longer reports this finding", "error")
  const path = absPath(ctx, row.at)
  let lead: string
  try {
    if (Math.floor(statSync(path).mtimeMs) > (ctx.store.get().resultFrom ?? 0))
      return toast(ctx, "suppress: the file changed since the report; run again first", "error")
    // A clone location row suppresses that copy, so the engine sees its own `at`.
    const r = suppressEdit({ ...row.finding, at: row.at }, path, readFileSync(path, "utf8"))
    if (!r.ok) return toast(ctx, `suppress: ${r.reason}`, "error")
    writeSuppression(r.edit)
    ctx.store.dispatch({ type: "suppressed", findingId: row.finding.id })
    update(ctx, (v) => ({ ...v, undo: [...v.undo, { kind: "comment", ...r.edit, findingId: row.finding.id }] }))
    lead = `suppressed ${row.at.path}:${r.edit.line} · u undo`
  } catch (e) {
    return toast(ctx, `suppress: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  await runEngine(ctx, lead)
}

async function undoLast(ctx: Ctx): Promise<void> {
  const last = ctx.view.undo.at(-1)
  if (!last) return
  if (last.kind === "notes") {
    for (const note of last.notes) ctx.store.dispatch({ type: "note-added", note })
    update(ctx, (v) => ({ ...v, undo: v.undo.slice(0, -1) }))
    return toast(ctx, last.notes.length === 1 ? "note restored" : `${last.notes.length} notes restored`)
  }
  const root = ctx.store.get().root
  try {
    if (last.kind === "comment") removeSuppression(last)
    else if (last.kind === "config") revertConfigEdit(root, last.edit)
    else revertEdits(root, last.edits)
  } catch (e) {
    return toast(ctx, `undo: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  if (last.kind !== "files") ctx.store.dispatch({ type: "unsuppressed", findingId: last.findingId })
  update(ctx, (v) => ({ ...v, undo: v.undo.slice(0, -1) }))
  const lead = last.kind === "comment" ? `removed suppression at ${relative(root, last.path)}:${last.line}` : `undid: ${last.summary}`
  await runEngine(ctx, lead)
}

/** Menu x: fallow's own fix for the finding, previewed on a copy of the project (review-4 P21). */
async function openFix(ctx: Ctx): Promise<void> {
  const f = selectedRow(ctx.store.get(), ctx.view)?.finding
  if (!f || !ctx.fixPreview) return
  update(ctx, (v) => ({ ...v, overlay: "fix", fix: { findingId: f.id, loading: true, plans: [], edits: [], others: 0 } }))
  let preview: FixPreview
  try {
    preview = await ctx.fixPreview(ctx.store.get().result?.findings ?? [])
  } catch (e) {
    update(ctx, (v) => ({ ...v, overlay: undefined }))
    return toast(ctx, `fix: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  if (ctx.view.overlay !== "fix" || ctx.view.fix.findingId !== f.id) return
  const mine = preview.plans.filter((p) => p.findingId === f.id)
  const plans = mine.filter((p) => p.status === "planned")
  const paths = new Set(plans.map((p) => p.at.path))
  const edits = preview.files.filter((e) => paths.has(e.path))
  if (plans.length === 0 || edits.length === 0) {
    update(ctx, (v) => ({ ...v, overlay: undefined }))
    const why = mine.find((p) => p.skipReason)?.skipReason
    return toast(ctx, `fix: fallow has no fix for this finding${why ? ` (${why})` : ""}`, "error")
  }
  const others = preview.plans.filter((p) => p.status === "planned" && p.findingId !== f.id && paths.has(p.at.path)).length
  update(ctx, (v) => ({ ...v, fix: { findingId: f.id, loading: false, plans, edits, others } }))
}

async function writeFix(ctx: Ctx): Promise<void> {
  const { plans, edits, others } = ctx.view.fix
  update(ctx, (v) => ({ ...v, overlay: undefined }))
  const root = ctx.store.get().root
  try {
    writeEdits(root, edits)
  } catch (e) {
    return toast(ctx, `fix: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  const what = plans.map((p) => `${p.type.replace(/_/g, " ")}${p.name ? ` ${p.name}` : ""}`).join(", ")
  const summary = `${what}${others > 0 ? ` and ${others} more in the same file${edits.length > 1 ? "s" : ""}` : ""}`
  update(ctx, (v) => ({ ...v, undo: [...v.undo, { kind: "files", summary, edits }] }))
  await runEngine(ctx, `fallow fixed: ${summary} · u undo`)
}

const IGNORE_SCOPES: readonly IgnoreScope[] = ["export", "file", "dependency"]

/** Menu i: the config entries that would silence the finding. None fits: say why instead. */
async function openIgnore(ctx: Ctx): Promise<void> {
  const f = selectedRow(ctx.store.get(), ctx.view)?.finding
  if (!f) return
  update(ctx, (v) => ({ ...v, overlay: "ignore", ignorePicker: { findingId: f.id, options: [], index: 0, loading: true } }))
  const existing = await readConfig(ctx.store.get().root, ctx.fallow)
  if (ctx.view.overlay !== "ignore" || ctx.view.ignorePicker.findingId !== f.id) return
  const results = IGNORE_SCOPES.map((scope) => ({ scope, r: ignoreEdit(f, scope, existing) }))
  const options: IgnoreOption[] = results.flatMap(({ scope, r }) => (r.ok ? [{ scope, summary: r.summary, edit: r.edit }] : []))
  if (options.length === 0) {
    update(ctx, (v) => ({ ...v, overlay: undefined }))
    // "already in" says more than "not an export", so it wins.
    const reasons = results.flatMap(({ r }) => (r.ok ? [] : [r.reason]))
    return toast(ctx, `ignore: ${reasons.find((x) => x.startsWith("already")) ?? reasons[0] ?? "nothing fits"}`, "error")
  }
  update(ctx, (v) => ({ ...v, ignorePicker: { ...v.ignorePicker, options, loading: false } }))
}

function stepIgnore(ctx: Ctx, delta: number): void {
  const n = ctx.view.ignorePicker.options.length
  if (n > 0) update(ctx, (v) => ({ ...v, ignorePicker: { ...v.ignorePicker, index: (v.ignorePicker.index + delta + n) % n } }))
}

async function writeIgnore(ctx: Ctx): Promise<void> {
  const { findingId, options, index } = ctx.view.ignorePicker
  const o = options[index]
  update(ctx, (v) => ({ ...v, overlay: undefined }))
  if (!o) return
  try {
    writeConfigEdit(ctx.store.get().root, o.edit)
  } catch (e) {
    return toast(ctx, `ignore: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  // Like a suppress: the finding leaves the report without being fixed.
  ctx.store.dispatch({ type: "suppressed", findingId })
  update(ctx, (v) => ({ ...v, undo: [...v.undo, { kind: "config", findingId, summary: o.summary, edit: o.edit }] }))
  await runEngine(ctx, `${o.summary} (${o.edit.path}) · u undo`)
}

function copySelected(ctx: Ctx): void {
  const row = selectedRow(ctx.store.get(), ctx.view)
  if (!row) return
  const ref = row.at.line > 0 ? `${row.at.path}:${row.at.line}` : row.at.path
  ctx.app.copy(ref)
  toast(ctx, `copied ${ref}`)
}

/** Starts watch mode; exported so a --watch flag can turn it on at start. */
export function startWatch(ctx: Ctx): void {
  if (watchers.has(ctx.store)) return
  // Changes saved during a run share one more run when it ends.
  let queued = false
  const onChange = async () => {
    if (queued) return
    queued = true
    await runIdle(ctx.store)
    queued = false
    await runEngine(ctx)
  }
  const failed = (e: Error) => {
    watchers.delete(ctx.store)
    update(ctx, (v) => ({ ...v, watching: false }))
    toast(ctx, `watch stopped: ${e.message}`, "error")
  }
  watchers.set(ctx.store, watchTree(ctx.store.get().root, () => void onChange(), failed))
  update(ctx, (v) => ({ ...v, watching: true }))
}

export function stopWatch(ctx: Ctx): void {
  watchers.get(ctx.store)?.()
  watchers.delete(ctx.store)
  update(ctx, (v) => ({ ...v, watching: false }))
}

/**
 * Shows a finding: its panel, its group and its row. The filter stays only
 * when it still shows the finding. False when the finding is not in the result.
 */
function reveal(ctx: Ctx, findingId: string): boolean {
  const s = ctx.store.get()
  const f = s.result?.findings.find((x) => x.id === findingId)
  if (!f) return false
  const panel = panelOf(f)
  const group = groupsOf(s, panel).findIndex((g) => g.findings.some((x) => x.id === findingId))
  if (group < 0) return false
  const v = ctx.view
  const at = (view: ViewState) => rowsOf(s, view).findIndex((r) => r.finding.id === findingId && r.depth === 0)
  const cur = v.panels[panel]
  let next: ViewState = {
    ...v,
    panel,
    // An agent talking about a clone means its copies: show them.
    expanded: f.type === "clone" && !v.expanded.includes(f.id) ? [...v.expanded, f.id] : v.expanded,
    overlay: v.overlay === "menu" ? undefined : v.overlay,
    panels: { ...v.panels, [panel]: group === cur.group ? cur : { group, cursor: 0, offset: 0 } },
  }
  if (panel !== v.panel || at(next) < 0) next = { ...next, filter: { text: "", editing: false } }
  // An inherited finding is hidden while the list shows only what the branch introduced.
  if (at(next) < 0) next = { ...next, introducedOnly: false }
  ctx.setView(next)
  moveTo(ctx, at(next))
  return true
}

/** Ids of findings with a note the user can see, in panel, group and list order. */
function notedOrder(ctx: Ctx): { order: string[]; noted: Set<string> } {
  const s = ctx.store.get()
  const noted = new Set(
    s.notes.filter((n) => n.author === "user" || ctx.view.agentNotesShown).map((n) => n.findingId),
  )
  const order = PANELS.flatMap((p) => groupsOf(s, p).flatMap((g) => g.findings.map((f) => f.id)))
  return { order, noted }
}

const hasNotes = (ctx: Ctx) => {
  const { order, noted } = notedOrder(ctx)
  return order.some((id) => noted.has(id))
}

function jumpNote(ctx: Ctx, delta: 1 | -1): void {
  const { order, noted } = notedOrder(ctx)
  const here = selectedRow(ctx.store.get(), ctx.view)?.finding.id
  let i = here === undefined ? -1 : order.indexOf(here)
  if (i < 0 && delta < 0) i = order.length
  for (i += delta; i >= 0 && i < order.length; i += delta) {
    const id = order[i]
    if (id !== undefined && noted.has(id)) {
      reveal(ctx, id)
      return
    }
  }
  toast(ctx, delta > 0 ? "no later note" : "no earlier note")
}

function placeOf(v: ViewState): Place {
  return { panel: v.panel, panels: v.panels, expanded: v.expanded, filter: { ...v.filter, editing: false } }
}

function goBack(ctx: Ctx): void {
  const place = ctx.view.beforeFocus
  if (!place) return
  update(ctx, (v) => ({ ...v, ...place, beforeFocus: undefined, previewScroll: 0 }))
}

/**
 * Moves the view to Session.focus whenever a client (an agent, the session
 * CLI) changes it. The first agent move saves the user's place for b.
 * Also moves off an empty panel when the first result arrives.
 * Returns the function that stops following.
 */
export function followFocus(ctx: Ctx): () => void {
  let last = ctx.store.get().focus
  let started = ctx.store.get().result !== undefined
  return ctx.store.subscribe((s) => {
    // The first result starts on a panel with findings, as emptying one does later (review-5 P22).
    if (!started && s.result) {
      started = true
      if (rowsOf(s, ctx.view).length === 0) focusNextWithRows(ctx)
    }
    if (s.focus === last) return
    last = s.focus
    if (s.focus === undefined) return
    const before = ctx.view.beforeFocus ?? placeOf(ctx.view)
    if (reveal(ctx, s.focus)) update(ctx, (v) => ({ ...v, beforeFocus: before }))
  })
}

function openThemes(ctx: Ctx): void {
  const t = ctx.themes
  if (!t) return
  const opened = t.current()
  const index = Math.max(0, t.names().indexOf(opened))
  update(ctx, (v) => ({ ...v, overlay: "themes", themePicker: { opened, index } }))
}

/** Moves the highlight and shows that theme at once (live preview). */
function stepTheme(ctx: Ctx, delta: number): void {
  const names = ctx.themes?.names() ?? []
  if (names.length === 0) return
  const index = (ctx.view.themePicker.index + delta + names.length) % names.length
  update(ctx, (v) => ({ ...v, themePicker: { ...v.themePicker, index } }))
  ctx.themes?.set(names[index] ?? ctx.view.themePicker.opened)
}

function keepTheme(ctx: Ctx): void {
  // The highlighted name: set() may still be loading it, so current() can lag.
  const name = ctx.themes?.names()[ctx.view.themePicker.index]
  update(ctx, (v) => ({ ...v, overlay: undefined }))
  if (!name || !ctx.statePath) return
  try {
    updateState(ctx.statePath, (s) => ({ ...s, theme: name }))
  } catch (e) {
    return toast(ctx, `could not save the theme: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  const pinned = ctx.themes?.pinned
  if (pinned && pinned !== name) toast(ctx, `${name} for now; config.json sets theme "${pinned}" for the next start`)
}

function cancelThemes(ctx: Ctx): void {
  ctx.themes?.set(ctx.view.themePicker.opened)
  update(ctx, (v) => ({ ...v, overlay: undefined }))
}

function scrollHelp(ctx: Ctx, delta: number): void {
  const max = Math.max(0, ctx.app.helpMaxScroll?.() ?? helpEntries(ctx).length)
  update(ctx, (v) => ({ ...v, helpScroll: Math.max(0, Math.min(v.helpScroll + delta, max)) }))
}

function quit(ctx: Ctx): void {
  stopWatch(ctx)
  // ctrl+c quits from the composer too
  keepDraft(ctx)
  if (ctx.statePath) {
    try {
      rememberView(ctx.store.get().root, ctx.statePath, ctx.view)
    } catch {
      // Quitting matters more than remembering the panel.
    }
  }
  ctx.app.quit()
}

function closeMenu(ctx: Ctx): void {
  update(ctx, (v) => ({ ...v, overlay: undefined }))
}

function setFilter(ctx: Ctx, text: string, editing: boolean): void {
  const changed = text !== ctx.view.filter.text
  update(ctx, (v) => ({ ...v, filter: { text, editing } }))
  // A new query starts at its first match, not wherever the old cursor index lands.
  if (changed) moveTo(ctx, 0)
  clampCursor(ctx)
}

const N: readonly Mode[] = ["normal"]
const inAudit = (ctx: Ctx) => ctx.store.get().result?.audit !== undefined
const notRunning = (ctx: Ctx) => ctx.store.get().run.state !== "running"

export const commands: readonly Command[] = [
  // Panels
  { id: "panel.next", agent: "safe", keys: ["tab"], label: "next panel", group: "Panels", modes: N, enabled: always, run: (c) => stepPanel(c, 1) },
  { id: "panel.previous", agent: "safe", keys: ["shift+tab"], label: "previous panel", group: "Panels", modes: N, enabled: always, run: (c) => stepPanel(c, -1) },
  { id: "panel.dead-code", agent: "safe", keys: ["1"], label: "Dead Code", group: "Panels", modes: N, enabled: always, run: (c) => focusPanel(c, "dead-code") },
  { id: "panel.dupes", agent: "safe", keys: ["2"], label: "Dupes", group: "Panels", modes: N, enabled: always, run: (c) => focusPanel(c, "dupes") },
  { id: "panel.health", agent: "safe", keys: ["3"], label: "Health", group: "Panels", modes: N, enabled: always, run: (c) => focusPanel(c, "health") },
  { id: "group.next", agent: "safe", keys: ["l", "right", "J"], label: "next group", group: "Panels", modes: N, enabled: always, run: (c) => stepGroup(c, 1) },
  { id: "group.previous", agent: "safe", keys: ["h", "left", "K"], label: "previous group", group: "Panels", modes: N, enabled: always, run: (c) => stepGroup(c, -1) },

  // Move
  { id: "cursor.down", agent: "safe", keys: ["j", "down"], label: "down", group: "Move", modes: N, enabled: always, run: (c) => moveBy(c, 1) },
  { id: "cursor.up", agent: "safe", keys: ["k", "up"], label: "up", group: "Move", modes: N, enabled: always, run: (c) => moveBy(c, -1) },
  { id: "cursor.half-page-down", agent: "safe", keys: ["ctrl+d"], label: "half page down", group: "Move", modes: N, enabled: always, run: (c) => moveBy(c, halfPage(c)) },
  { id: "cursor.half-page-up", agent: "safe", keys: ["ctrl+u"], label: "half page up", group: "Move", modes: N, enabled: always, run: (c) => moveBy(c, -halfPage(c)) },
  { id: "cursor.first", agent: "safe", keys: ["g"], label: "first", group: "Move", modes: N, enabled: always, run: (c) => moveTo(c, 0) },
  { id: "cursor.last", agent: "safe", keys: ["G"], label: "last", group: "Move", modes: N, enabled: always, run: (c) => moveTo(c, Infinity) },
  { id: "preview.down", agent: "safe", keys: ["]"], label: "scroll preview down", group: "Move", modes: N, enabled: hasSelection, run: (c) => scrollPreview(c, PREVIEW_STEP) },
  { id: "preview.up", agent: "safe", keys: ["["], label: "scroll preview up", group: "Move", modes: N, enabled: hasSelection, run: (c) => scrollPreview(c, -PREVIEW_STEP) },

  // Finding
  { id: "finding.open", agent: { refused: "hands the terminal to $EDITOR" }, keys: ["enter"], label: "open", group: "Finding", modes: N, footer: 1, enabled: hasSelection, run: openSelected },
  {
    id: "clone.fold",
    agent: "safe",
    keys: ["space"],
    label: (c) => (selectedClone(c) && c.view.expanded.includes(selectedClone(c)?.id ?? "") ? "collapse" : "expand"),
    group: "Finding",
    modes: N,
    footer: 2,
    enabled: (c) => selectedClone(c) !== undefined,
    run: toggleFold,
  },
  {
    id: "clone.compare",
    agent: "safe",
    keys: ["c"],
    label: (c) => (comparing(c) ? "show code" : "compare copies"),
    group: "Finding",
    modes: N,
    footer: 2.5,
    enabled: (c) => selectedClone(c) !== undefined,
    run: toggleCompare,
  },
  { id: "compare.next", agent: "safe", keys: ["."], label: "next pair of copies", group: "Finding", modes: N, footer: 2.6, enabled: (c) => comparing(c) && (selectedClone(c)?.instances.length ?? 0) > 2, run: (c) => stepPair(c, 1) },
  { id: "compare.previous", agent: "safe", keys: [","], label: "previous pair of copies", group: "Finding", modes: N, footer: 2.7, enabled: (c) => comparing(c) && (selectedClone(c)?.instances.length ?? 0) > 2, run: (c) => stepPair(c, -1) },
  { id: "menu.open", agent: "safe", keys: ["a"], label: "actions", group: "Finding", modes: N, footer: 3, enabled: hasSelection, run: (c) => update(c, (v) => ({ ...v, overlay: "menu" })) },
  { id: "finding.suppress", agent: { refused: "writes a source file" }, keys: ["s"], label: "suppress", group: "Finding", modes: N, enabled: hasSelection, run: suppressSelected },
  { id: "focus.back", agent: "safe", keys: ["b"], label: "back to my place", group: "Move", modes: N, footer: 0, enabled: (c) => c.view.beforeFocus !== undefined, run: goBack },
  { id: "note.next", agent: "safe", keys: ["] n"], label: "next note", group: "Move", modes: N, enabled: hasNotes, run: (c) => jumpNote(c, 1) },
  { id: "note.previous", agent: "safe", keys: ["[ n"], label: "previous note", group: "Move", modes: N, enabled: hasNotes, run: (c) => jumpNote(c, -1) },
  { id: "notes.toggle", agent: "safe", keys: ["n"], label: (c) => (c.view.agentNotesShown ? "hide agent notes" : "show agent notes"), group: "View", modes: N, enabled: always, run: (c) => update(c, (v) => ({ ...v, agentNotesShown: !v.agentNotesShown })) },
  { id: "suppress.undo", agent: { refused: "writes a source file" }, keys: ["u"], label: (c) => (c.view.undo.at(-1)?.kind === "notes" ? "undo delete" : "undo suppress"), group: "Finding", modes: ["normal", "thread"], enabled: (c) => c.view.undo.length > 0, run: undoLast },
  { id: "finding.copy", agent: { refused: "overwrites the user's clipboard" }, keys: ["y"], label: "copy path:line", group: "Finding", modes: N, enabled: hasSelection, run: copySelected },
  {
    id: "finding.delegate",
    agent: { refused: "starts pi, which spends money; use vallow session delegate" },
    keys: ["p"],
    label: "fix with pi",
    group: "Finding",
    modes: N,
    enabled: (c) => c.delegate !== undefined && hasSelection(c),
    run: (c) => delegateFindings(c, [selectedRow(c.store.get(), c.view)?.finding.id ?? ""].filter(Boolean)),
  },
  {
    id: "list.delegate",
    agent: { refused: "starts pi, which spends money; use vallow session delegate" },
    keys: ["P"],
    label: "fix every listed finding with pi",
    group: "Finding",
    modes: N,
    enabled: (c) => c.delegate !== undefined && hasSelection(c),
    run: askDelegate,
  },
  { id: "finding.diff", agent: { refused: "opens a pane or hands the terminal to $PAGER" }, keys: ["d"], label: "branch diff of this file", group: "Finding", modes: N, enabled: (c) => inAudit(c) && hasSelection(c), run: diffSelected },
  {
    id: "audit.introduced-only",
    agent: "safe",
    keys: ["i"],
    label: (c) => (c.view.introducedOnly ? "show all" : "introduced only"),
    group: "View",
    modes: N,
    footer: 1.7,
    enabled: inAudit,
    run: (c) => {
      // Stay on the same finding; it only moves when the new list hides it.
      const id = selectedRow(c.store.get(), c.view)?.finding.id
      update(c, (v) => ({ ...v, introducedOnly: !v.introducedOnly }))
      const at = rowsOf(c.store.get(), c.view).findIndex((r) => r.finding.id === id && r.depth === 0)
      if (at >= 0) moveTo(c, at)
      else clampCursor(c)
    },
  },

  // Comments: m writes, t walks a finding's threads, A sends the open ones to an agent.
  { id: "comment.new", agent: { refused: "writes as the user" }, keys: ["m"], label: "comment", group: "Finding", modes: ["normal", "thread"], enabled: (c) => commentTarget(c) !== undefined, run: (c) => openComposer(c, commentTarget(c) ?? "") },
  { id: "thread.open", agent: "safe", keys: ["t"], label: "comments", group: "Finding", modes: N, footer: 1.5, enabled: (c) => { const id = selectedRow(c.store.get(), c.view)?.finding.id; return id !== undefined && threadNotes(c.store.get(), c.view, id).length > 0 }, run: openThread },
  { id: "gone.open", agent: "safe", keys: ["t"], label: "answered on fixed findings", group: "Finding", modes: N, enabled: (c) => goneThreads(c.store.get(), c.view).length > 0, run: openGone },
  { id: "row.resolve", agent: { refused: "changes the user's thread" }, keys: ["R"], label: (c) => (rowThread(c)?.resolvedAt ? "reopen comment" : "resolve comment"), group: "Finding", modes: N, enabled: (c) => rowThread(c) !== undefined, run: resolveRow },
  { id: "agents.open", agent: { refused: "sends the user's comments to an agent" }, keys: ["A"], label: "send comments to my agent", group: "Finding", modes: ["normal", "thread"], enabled: (c) => c.agents !== undefined && hasOpenComments(c), run: openAgents },
  { id: "thread.down", agent: "safe", keys: ["j", "down"], label: "next note", group: "Finding", modes: ["thread"], enabled: always, run: (c) => stepNote(c, 1) },
  { id: "thread.up", agent: "safe", keys: ["k", "up"], label: "previous note", group: "Finding", modes: ["thread"], enabled: always, run: (c) => stepNote(c, -1) },
  { id: "thread.reply", agent: { refused: "writes as the user" }, keys: ["r"], label: "reply", group: "Finding", modes: ["thread"], footer: 1, enabled: (c) => selectedNote(c.store.get(), c.view) !== undefined, run: (c) => { const n = selectedNote(c.store.get(), c.view); if (n) openComposer(c, n.findingId, n.id) } },
  { id: "thread.resolve", agent: { refused: "changes the user's thread" }, keys: ["R"], label: (c) => (threadOf(c)?.resolvedAt ? "reopen" : "resolve"), group: "Finding", modes: ["thread"], footer: 2, enabled: (c) => threadOf(c) !== undefined, run: toggleResolved },
  { id: "thread.delete", agent: { refused: "deletes the user's note" }, keys: ["x"], label: "delete", group: "Finding", modes: ["thread"], footer: 4, enabled: (c) => selectedNote(c.store.get(), c.view)?.author === "user", run: askDelete },
  { id: "confirm.delete", agent: { refused: "deletes the user's note" }, keys: ["y"], label: "delete", group: "Finding", modes: ["confirm"], footer: 1, enabled: (c) => c.view.confirm?.kind === "delete", run: (c) => { if (c.view.confirm?.kind === "delete") deleteNote(c, c.view.confirm.noteId) } },
  { id: "confirm.delegate", agent: { refused: "starts pi, which spends money; use vallow session delegate" }, keys: ["y"], label: (c) => `send ${c.view.confirm?.kind === "delegate" ? c.view.confirm.findingIds.length : 0} to pi`, group: "Finding", modes: ["confirm"], footer: 1, enabled: (c) => c.view.confirm?.kind === "delegate", run: delegateConfirmed },
  { id: "confirm.cancel", agent: "safe", keys: ["escape", "n"], label: (c) => (c.view.confirm?.kind === "delegate" ? "cancel" : "keep"), group: "Finding", modes: ["confirm"], footer: 2, enabled: always, run: (c) => { const sending = c.view.confirm?.kind === "delegate"; update(c, (v) => ({ ...v, confirm: undefined })); toast(c, sending ? "nothing sent" : "kept") } },
  { id: "thread.close", agent: "safe", keys: ["escape"], label: "back to the list", group: "Finding", modes: ["thread"], footer: 6, enabled: always, run: (c) => update(c, (v) => ({ ...v, thread: undefined })) },
  { id: "composer.save", agent: { refused: "writes as the user" }, keys: ["ctrl+s"], label: "save", group: "Finding", modes: ["composer"], footer: 1, enabled: always, run: saveComment },
  { id: "composer.newline", agent: "safe", keys: ["enter"], label: "new line", group: "Finding", modes: ["composer"], footer: 2, enabled: always, run: (c) => typeComment(c, `${c.view.composer?.text ?? ""}\n`) },
  { id: "composer.erase", agent: "safe", keys: ["backspace"], label: "erase", group: "Finding", modes: ["composer"], enabled: always, run: (c) => typeComment(c, [...(c.view.composer?.text ?? "")].slice(0, -1).join("")) },
  { id: "composer.cancel", agent: "safe", keys: ["escape"], label: "close, keep draft", group: "Finding", modes: ["composer"], footer: 3, enabled: always, run: keepDraft },
  { id: "agents.down", agent: "safe", keys: ["j", "down"], label: "next", group: "Finding", modes: ["agents"], enabled: always, run: (c) => stepAgent(c, 1) },
  { id: "agents.up", agent: "safe", keys: ["k", "up"], label: "previous", group: "Finding", modes: ["agents"], enabled: always, run: (c) => stepAgent(c, -1) },
  { id: "agents.send", agent: { refused: "sends the user's comments to an agent" }, keys: ["enter"], label: "send", group: "Finding", modes: ["agents"], footer: 1, enabled: (c) => !c.view.agentPicker.loading && c.view.agentPicker.entries.length > 0, run: sendComments },
  { id: "agents.again", agent: { refused: "sends the user's comments to an agent" }, keys: ["A"], label: "send to the same pane again", group: "Finding", modes: ["agents"], enabled: (c) => { const p = c.view.agentPicker; const e = p.entries[p.index]; return !p.loading && e?.kind === "pane" && e.block === p.remembered }, run: sendComments },
  { id: "agents.close", agent: "safe", keys: ["escape"], label: "close", group: "Finding", modes: ["agents"], footer: 2, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: undefined })) },

  // The action menu: its keys only, and any other key closes it (handleKey).
  { id: "menu.suppress", agent: { refused: "writes a source file" }, keys: ["s"], label: "suppress", group: "Finding", modes: ["menu"], footer: 1, enabled: always, run: (c) => (closeMenu(c), suppressSelected(c)) },
  { id: "menu.open-editor", agent: { refused: "hands the terminal to $EDITOR" }, keys: ["o", "enter"], label: "open", group: "Finding", modes: ["menu"], footer: 2, enabled: always, run: (c) => (closeMenu(c), openSelected(c)) },
  { id: "menu.copy", agent: { refused: "overwrites the user's clipboard" }, keys: ["y"], label: "copy", group: "Finding", modes: ["menu"], footer: 3, enabled: always, run: (c) => (closeMenu(c), copySelected(c)) },
  { id: "menu.fix", agent: { refused: "writes source files" }, keys: ["x"], label: "fix with fallow", group: "Finding", modes: ["menu"], footer: 3.4, enabled: (c) => c.fixPreview !== undefined && selectedRow(c.store.get(), c.view)?.finding.type === "dead-code", run: openFix },
  { id: "fix.write", agent: { refused: "writes source files" }, keys: ["enter"], label: "write it", group: "Finding", modes: ["fix"], footer: 1, enabled: (c) => !c.view.fix.loading && c.view.fix.edits.length > 0, run: writeFix },
  { id: "fix.close", agent: "safe", keys: ["escape"], label: "cancel", group: "Finding", modes: ["fix"], footer: 2, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: undefined })) },
  { id: "menu.ignore", agent: { refused: "writes the project's fallow config" }, keys: ["f"], label: "ignore in .fallowrc", group: "Finding", modes: ["menu"], footer: 3.5, enabled: (c) => selectedRow(c.store.get(), c.view)?.finding.type === "dead-code", run: openIgnore },
  { id: "menu.close", agent: "safe", keys: ["escape"], label: "close", group: "Finding", modes: ["menu"], footer: 4, enabled: always, run: closeMenu },
  { id: "ignore.down", agent: "safe", keys: ["j", "down"], label: "next", group: "Finding", modes: ["ignore"], enabled: always, run: (c) => stepIgnore(c, 1) },
  { id: "ignore.up", agent: "safe", keys: ["k", "up"], label: "previous", group: "Finding", modes: ["ignore"], enabled: always, run: (c) => stepIgnore(c, -1) },
  { id: "ignore.write", agent: { refused: "writes the project's fallow config" }, keys: ["enter"], label: "write it", group: "Finding", modes: ["ignore"], footer: 1, enabled: (c) => !c.view.ignorePicker.loading && c.view.ignorePicker.options.length > 0, run: writeIgnore },
  { id: "ignore.close", agent: "safe", keys: ["escape"], label: "cancel", group: "Finding", modes: ["ignore"], footer: 2, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: undefined })) },

  // View
  { id: "filter.open", agent: { refused: "opens a text field, and agents may not type" }, keys: ["/"], label: "filter", group: "View", modes: N, footer: 4, enabled: always, run: (c) => setFilter(c, "", true) },
  { id: "filter.clear", agent: "safe", keys: ["escape"], label: "clear filter", group: "View", modes: N, enabled: (c) => c.view.filter.text !== "", run: (c) => setFilter(c, "", false) },
  { id: "filter.keep", agent: "safe", keys: ["enter"], label: "keep", group: "View", modes: ["filter"], footer: 1, enabled: always, run: (c) => setFilter(c, c.view.filter.text, false) },
  { id: "filter.cancel", agent: "safe", keys: ["escape"], label: "clear", group: "View", modes: ["filter"], footer: 2, enabled: always, run: (c) => setFilter(c, "", false) },
  { id: "filter.erase", agent: "safe", keys: ["backspace"], label: "erase", group: "View", modes: ["filter"], enabled: always, run: (c) => setFilter(c, [...c.view.filter.text].slice(0, -1).join(""), true) },
  { id: "watch.toggle", agent: { refused: "starts file watchers; use vallow session rerun" }, keys: ["w"], label: (c) => (c.view.watching ? "stop watching" : "watch"), group: "View", modes: N, enabled: always, run: (c) => (c.view.watching ? stopWatch(c) : startWatch(c)) },

  // App
  { id: "run.rerun", agent: { refused: "use vallow session rerun, which waits and reports" }, keys: ["r"], label: "refresh", group: "App", modes: N, footer: 5, enabled: notRunning, run: runEngine },
  { id: "theme.pick", agent: "safe", keys: ["T"], label: "theme", group: "View", modes: N, enabled: (c) => c.themes !== undefined, run: openThemes },
  { id: "themes.down", agent: "safe", keys: ["j", "down"], label: "next theme", group: "View", modes: ["themes"], enabled: always, run: (c) => stepTheme(c, 1) },
  { id: "themes.up", agent: "safe", keys: ["k", "up"], label: "previous theme", group: "View", modes: ["themes"], enabled: always, run: (c) => stepTheme(c, -1) },
  { id: "themes.keep", agent: { refused: "writes the user's config" }, keys: ["enter"], label: "keep", group: "View", modes: ["themes"], footer: 1, enabled: always, run: keepTheme },
  { id: "themes.cancel", agent: "safe", keys: ["escape"], label: "cancel", group: "View", modes: ["themes"], footer: 2, enabled: always, run: cancelThemes },
  { id: "palette.open", agent: { refused: "opens a text field, and agents may not type" }, keys: [":"], label: "commands", group: "App", modes: N, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: "palette", palette: { query: "", index: 0 } })) },
  { id: "palette.run", agent: { refused: "runs any command, refused ones included" }, keys: ["enter"], label: "run", group: "App", modes: ["palette"], footer: 1, enabled: (c) => paletteEntries(c).length > 0, run: runPalette },
  { id: "palette.close", agent: "safe", keys: ["escape"], label: "close", group: "App", modes: ["palette"], footer: 2, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: undefined })) },
  { id: "palette.down", agent: "safe", keys: ["down", "ctrl+n"], label: "next", group: "App", modes: ["palette"], enabled: always, run: (c) => stepPalette(c, 1) },
  { id: "palette.up", agent: "safe", keys: ["up", "ctrl+p"], label: "previous", group: "App", modes: ["palette"], enabled: always, run: (c) => stepPalette(c, -1) },
  { id: "palette.erase", agent: "safe", keys: ["backspace"], label: "erase", group: "App", modes: ["palette"], enabled: always, run: (c) => setPaletteQuery(c, [...c.view.palette.query].slice(0, -1).join("")) },
  { id: "help.open", agent: "safe", keys: ["?"], label: "help", group: "App", modes: ["normal", "thread"], footer: 6, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: "help", helpScroll: 0 })) },
  { id: "help.down", agent: "safe", keys: ["j", "down"], label: "scroll down", group: "App", modes: ["help"], enabled: always, run: (c) => scrollHelp(c, 1) },
  { id: "help.up", agent: "safe", keys: ["k", "up"], label: "scroll up", group: "App", modes: ["help"], enabled: always, run: (c) => scrollHelp(c, -1) },
  { id: "help.page-down", agent: "safe", keys: ["ctrl+d", "pagedown"], label: "half page down", group: "App", modes: ["help"], enabled: always, run: (c) => scrollHelp(c, halfPage(c)) },
  { id: "help.page-up", agent: "safe", keys: ["ctrl+u", "pageup"], label: "half page up", group: "App", modes: ["help"], enabled: always, run: (c) => scrollHelp(c, -halfPage(c)) },
  { id: "help.top", agent: "safe", keys: ["g"], label: "top", group: "App", modes: ["help"], enabled: always, run: (c) => scrollHelp(c, -Infinity) },
  { id: "help.bottom", agent: "safe", keys: ["G"], label: "bottom", group: "App", modes: ["help"], enabled: always, run: (c) => scrollHelp(c, Infinity) },
  { id: "help.close", agent: "safe", keys: ["?", "escape"], label: "close", group: "App", modes: ["help"], footer: 1, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: undefined })) },
  { id: "app.quit", agent: { refused: "closes the user's session" }, keys: ["q"], label: "quit", group: "App", modes: ["normal", "help", "thread"], footer: 7, enabled: always, run: quit },
  { id: "app.interrupt", agent: { refused: "closes the user's session" }, keys: ["ctrl+c"], label: "quit", group: "App", modes: ["normal", "help", "menu", "themes", "filter", "palette", "composer", "agents", "thread", "ignore", "confirm", "fix"], enabled: always, run: quit },
]

function tableOf(ctx: Ctx): readonly Command[] {
  return ctx.commands ?? commands
}

export function labelOf(cmd: Command, ctx: Ctx): string {
  return typeof cmd.label === "string" ? cmd.label : cmd.label(ctx)
}

/** The command a key runs now, or undefined. */
export function commandFor(key: Key, ctx: Ctx): Command | undefined {
  const mode = modeOf(ctx.view)
  const prefix = ctx.view.keyPrefix
  const hit = (k: string) => {
    const [first = "", second, ...rest] = steps(k)
    if (rest.length) return false
    if (prefix === undefined) return second === undefined && matchesKey(key, first)
    return first === prefix && second !== undefined && matchesKey(key, second)
  }
  return tableOf(ctx).find((c) => c.modes.includes(mode) && c.keys.some(hit) && c.enabled(ctx))
}

/** The first key of an enabled two-key sequence that this key starts. */
function sequenceStart(key: Key, ctx: Ctx): string | undefined {
  const mode = modeOf(ctx.view)
  for (const c of tableOf(ctx)) {
    if (!c.modes.includes(mode) || !c.enabled(ctx)) continue
    for (const k of c.keys) {
      const [first = "", second] = steps(k)
      if (second !== undefined && matchesKey(key, first)) return first
    }
  }
  return undefined
}

/** How long a sequence's first key (the ] of ] n) waits for its second. */
export const KEY_SEQUENCE_MS = 1000

// Runs at once, so a mode the command opens takes the next key of the same burst.
/** Runs a command for a key or a click; a failure becomes a toast. */
export function runCommand(cmd: Command, ctx: Ctx): { handled: boolean; done: Promise<void> } {
  const fail = (e: unknown) => toast(ctx, `${cmd.id}: ${e instanceof Error ? e.message : String(e)}`, "error")
  try {
    return { handled: true, done: Promise.resolve(cmd.run(ctx)).catch(fail) }
  } catch (e) {
    fail(e)
    return { handled: true, done: Promise.resolve() }
  }
}

function startSequence(ctx: Ctx, prefix: string): void {
  update(ctx, (v) => ({ ...v, keyPrefix: prefix }))
  const timer = setTimeout(() => {
    if (ctx.view.keyPrefix === prefix) update(ctx, (v) => ({ ...v, keyPrefix: undefined }))
  }, KEY_SEQUENCE_MS)
  timer.unref?.()
}

/**
 * Runs the key's command. handled says whether the key was taken (what
 * tui's `keys` returns); done settles when the command has finished.
 */
export function dispatchKey(key: Key, ctx: Ctx): { handled: boolean; done: Promise<void> } {
  if (key.event === "release") return { handled: false, done: Promise.resolve() }
  if (ctx.view.keyPrefix !== undefined) {
    // The second key of a sequence; a key that ends none is handled on its own.
    const second = commandFor(key, ctx)
    update(ctx, (v) => ({ ...v, keyPrefix: undefined }))
    if (second) return runCommand(second, ctx)
  }
  const mode = modeOf(ctx.view)
  // In a text field a printable key is text, even one that is a command elsewhere (q).
  if (mode === "filter" && isText(key)) {
    setFilter(ctx, ctx.view.filter.text + key.text, true)
    return { handled: true, done: Promise.resolve() }
  }
  if (mode === "palette" && isText(key)) {
    setPaletteQuery(ctx, ctx.view.palette.query + key.text)
    return { handled: true, done: Promise.resolve() }
  }
  if (mode === "composer" && isText(key)) {
    typeComment(ctx, (ctx.view.composer?.text ?? "") + key.text)
    return { handled: true, done: Promise.resolve() }
  }
  const cmd = commandFor(key, ctx)
  // A key like ] runs its own command at once and also starts "] n".
  const prefix = sequenceStart(key, ctx)
  if (prefix !== undefined) startSequence(ctx, prefix)
  if (!cmd) {
    // Overlays and thread mode are modal: a key they do not bind does nothing behind them.
    if (prefix !== undefined || mode === "palette" || mode === "composer" || mode === "agents" || mode === "thread" || mode === "ignore" || mode === "confirm" || mode === "fix") {
      return { handled: true, done: Promise.resolve() }
    }
    // Menu and help are modal: a key they do not bind closes the menu and does nothing else.
    if (mode === "menu") closeMenu(ctx)
    return { handled: mode !== "normal", done: Promise.resolve() }
  }
  return runCommand(cmd, ctx)
}

export function handleKey(key: Key, ctx: Ctx): boolean {
  return dispatchKey(key, ctx).handled
}

export interface HelpEntry {
  id: string
  keys: string[]
  label: string
  group: CommandGroup
}

function entry(cmd: Command, ctx: Ctx, keys: readonly string[] = cmd.keys): HelpEntry {
  return { id: cmd.id, keys: keys.map(keyLabel), label: labelOf(cmd, ctx), group: cmd.group }
}

/** Enabled panel commands with the keys that run them now: an earlier command's key is not listed again. */
function panelCommands(ctx: Ctx): Array<{ cmd: Command; keys: string[] }> {
  const taken = new Set<string>()
  return tableOf(ctx).flatMap((cmd) => {
    if (!cmd.modes.includes("normal") || !cmd.enabled(ctx)) return []
    const keys = cmd.keys.filter((k) => !taken.has(k))
    for (const k of keys) taken.add(k)
    return [{ cmd, keys }]
  })
}

/** What the ? overlay lists: the panel commands that would run now, in table order. */
export function helpEntries(ctx: Ctx): HelpEntry[] {
  const behind: Ctx = { ...ctx, view: { ...ctx.view, overlay: undefined, filter: { ...ctx.view.filter, editing: false } } }
  const rows: HelpEntry[] = []
  for (const { cmd: c, keys } of panelCommands(behind)) {
    if (keys.length === 0) continue
    const e = entry(c, behind, keys)
    // One row per action: q and ctrl+c both quit, though ctrl+c also works in every overlay.
    const same = rows.find((r) => r.group === e.group && r.label === e.label)
    if (same) same.keys = [...same.keys, ...e.keys]
    else rows.push(e)
  }
  return rows
}

/** 0 for no match; higher is better. Letters in order, more for runs and word starts. */
export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().replace(/\s+/g, "")
  const t = text.toLowerCase()
  if (q === "") return 1
  const words = t.split(/[\s.\-:/]+/).filter(Boolean)
  // Best first: a prefix of the text, of one word, pieces that each start a word, a run inside a word,
  // then one word's letters in order from its first (fltr, filter). Letters spread over words never match.
  const tier = t.startsWith(q)
    ? 5
    : words.some((w) => w.startsWith(q))
      ? 4
      : startsOfWords(q, words)
        ? 3
        : t.includes(q)
          ? 2
          : words.some((w) => w[0] === q[0] && inOrder(q, w))
            ? 1
            : 0
  return tier === 0 ? 0 : tier * 100 - t.length / 10
}

function inOrder(q: string, word: string): boolean {
  let at = 0
  for (const ch of word) if (ch === q[at]) at++
  return at === q.length
}

/** Whether q splits into prefixes of consecutive words: "sprev" in "scroll preview up", not "sup". */
function startsOfWords(q: string, words: readonly string[]): boolean {
  return words.some((_, w) => piecesFrom(q, words, w))
}

function piecesFrom(q: string, words: readonly string[], w: number): boolean {
  if (q === "") return true
  const word = words[w] ?? ""
  for (let n = Math.min(q.length, word.length); n > 0; n--) {
    if (word.startsWith(q.slice(0, n)) && piecesFrom(q.slice(n), words, w + 1)) return true
  }
  return false
}

export interface PaletteEntry extends HelpEntry {
  score: number
}

/** What : lists for its query: every command that would run behind it, best match first. */
export function paletteEntries(ctx: Ctx): PaletteEntry[] {
  const behind: Ctx = { ...ctx, view: { ...ctx.view, overlay: undefined, filter: { ...ctx.view.filter, editing: false } } }
  const query = ctx.view.palette.query
  return panelCommands(behind)
    .filter(({ cmd: c }) => c.id !== "palette.open" && c.id !== "app.interrupt")
    .map(({ cmd: c, keys }) => {
      const e = entry(c, behind, keys)
      return { ...e, score: Math.max(fuzzyScore(query, e.label), fuzzyScore(query, e.id) - 1) }
    })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score)
}

function setPaletteQuery(ctx: Ctx, query: string): void {
  update(ctx, (v) => ({ ...v, palette: { query, index: 0 } }))
}

function stepPalette(ctx: Ctx, delta: number): void {
  const n = paletteEntries(ctx).length
  if (n === 0) return
  update(ctx, (v) => ({ ...v, palette: { ...v.palette, index: (v.palette.index + delta + n) % n } }))
}

async function runPalette(ctx: Ctx): Promise<void> {
  const pick = paletteEntries(ctx)[ctx.view.palette.index]
  update(ctx, (v) => ({ ...v, overlay: undefined }))
  const cmd = pick && tableOf(ctx).find((c) => c.id === pick.id)
  if (cmd?.enabled(ctx)) await cmd.run(ctx)
}

/** The keys that matter most, for the first-run hint line. */
export const HINT_IDS = ["cursor.down", "finding.open", "panel.next", "filter.open", "help.open"] as const

export function hintEntries(ctx: Ctx): HelpEntry[] {
  const table = tableOf(ctx)
  // A row with a thread puts t right after open, where a narrow footer keeps it (review-3 D3).
  // So does i in a branch review (review-6 P27).
  const ids = HINT_IDS.flatMap((id) => (id === "finding.open" ? [id, "thread.open", "audit.introduced-only"] : [id]))
  const always: readonly string[] = HINT_IDS
  return ids.flatMap((id) => {
    const c = table.find((x) => x.id === id)
    return c && c.keys.length > 0 && (always.includes(id) || c.enabled(ctx)) ? [entry(c, ctx)] : []
  })
}

/** The footer's chips for the current mode: enabled commands with a footer place. */
export function footerHints(ctx: Ctx): HelpEntry[] {
  const mode = modeOf(ctx.view)
  return tableOf(ctx)
    .filter((c) => c.footer !== undefined && c.modes.includes(mode) && c.keys.length > 0 && c.enabled(ctx))
    .sort((a, b) => (a.footer ?? 0) - (b.footer ?? 0))
    .map((c) => entry(c, ctx))
}

export interface BindingIssue {
  id: string
  message: string
}

/**
 * Applies user keybindings: a user's keys replace the command's defaults.
 * A key the user binds is taken from any other command that held it by
 * default in a shared mode. Unknown ids and keys two user bindings claim
 * in one mode are reported and skipped, never thrown.
 */
export function bindCommands(
  table: readonly Command[],
  user: Readonly<Record<string, readonly string[]>>,
): { commands: Command[]; issues: BindingIssue[] } {
  const issues: BindingIssue[] = []
  const byId = new Map(table.map((c) => [c.id, c]))
  const claimed: Array<{ id: string; key: string; modes: readonly Mode[] }> = []
  const userKeys = new Map<string, string[]>()
  for (const [id, keys] of Object.entries(user)) {
    const cmd = byId.get(id)
    if (!cmd) {
      issues.push({ id, message: `unknown command id "${id}"` })
      continue
    }
    const kept: string[] = []
    for (const key of keys) {
      const clash = claimed.find((c) => c.key === key && c.modes.some((m) => cmd.modes.includes(m)))
      if (clash) issues.push({ id, message: `"${key}" is already bound to ${clash.id}` })
      else {
        kept.push(key)
        claimed.push({ id, key, modes: cmd.modes })
      }
    }
    userKeys.set(id, kept)
  }
  const commands = table.map((c) => {
    const own = userKeys.get(c.id)
    if (own) return { ...c, keys: own }
    const keys = c.keys.filter((k) => !claimed.some((u) => u.key === k && u.modes.some((m) => c.modes.includes(m))))
    return keys.length === c.keys.length ? c : { ...c, keys }
  })
  return { commands, issues }
}
