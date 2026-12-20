// Every key Vallow takes is one row of `commands`. handleKey routes keys
// through it; help and the footer read it, so the three cannot drift.
// User keybindings replace a command's keys by id (bindCommands).
import { spawn, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { relative, resolve } from "node:path"
import type { Key } from "tui"
import { rerun } from "../core/store.ts"
import type { Store } from "../core/store.ts"
import { panelOf, type Engine, type Location, type Panel } from "../core/types.ts"
import type { Launch } from "../session/delegate.ts"
import { diffLaunch } from "./flows/diff.ts"
import { editorLaunch, type EditorLaunch } from "./flows/editor.ts"
import { suppressEdit } from "../engines/suppress.ts"
import { removeSuppression, writeSuppression } from "./flows/suppress.ts"
import { watchTree } from "./flows/watch.ts"
import { isText, keyLabel, matchesKey, steps } from "./keys.ts"
import {
  PANELS,
  comparedCopies,
  groupsOf,
  pairsOf,
  rowsOf,
  selectedIndex,
  selectedRow,
  type Place,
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
  /** The table in effect, after user keybindings; `commands` when absent. */
  commands?: readonly Command[]
  /**
   * Hands findings to a coding agent (agent-api's delegate): opens it beside
   * Vallow and returns its pane, or returns the prompt outside Rex. p and P
   * are off without it.
   */
  delegate?: (findingIds: string[]) => Promise<Launch>
  /** Runs an editor, diff or pager; `launch` when absent. Tests record the command instead. */
  launch?: (l: EditorLaunch, cwd: string) => Promise<Error | undefined>
}

/** Where keys go: an open filter, overlay or menu takes them before the panels. */
export type Mode = "normal" | "filter" | "menu" | "help"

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
  enabled(ctx: Ctx): boolean
  run(ctx: Ctx): void | Promise<void>
}

export function modeOf(v: ViewState): Mode {
  if (v.filter.editing) return "filter"
  if (v.overlay === "help") return "help"
  if (v.overlay === "menu") return "menu"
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

/** Re-runs the engine and says how it went: the time and the change in findings. */
export async function runEngine(ctx: Ctx): Promise<void> {
  const before = ctx.store.get().result?.findings.length
  await rerun(ctx.store, ctx.engine, ctx.args ?? [])
  const s = ctx.store.get()
  if (s.run.state === "failed") return toast(ctx, s.run.error, "error")
  if (s.run.state !== "done") return
  const after = s.result?.findings.length ?? 0
  const delta =
    before === undefined || before === after ? "" : after < before ? ` · ${before - after} fixed` : ` · ${after - before} new`
  clampCursor(ctx)
  toast(ctx, `refreshed in ${s.run.durationMs}ms${delta}`, after < (before ?? after) ? "success" : "info")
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

async function delegateFindings(ctx: Ctx, ids: string[]): Promise<void> {
  if (!ctx.delegate || ids.length === 0) return
  // A second pi on a finding the first is still fixing would fight over the same lines.
  const working = new Set(ctx.store.get().delegations.filter((d) => !d.outcome).flatMap((d) => d.findingIds))
  const fresh = ids.filter((id) => !working.has(id))
  if (fresh.length === 0) return toast(ctx, ids.length === 1 ? "pi is already on it" : "pi is already on all of them")
  ids = fresh
  const what = ids.length === 1 ? "1 finding" : `${ids.length} findings`
  const r = await ctx.delegate(ids)
  if (r.pane !== null) return toast(ctx, `pi is working on ${what}`)
  ctx.app.copy(r.prompt)
  toast(ctx, `not in Rex: copied the prompt for ${what}`)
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
  const error = await launchOf(ctx)(diffLaunch(env, s.root, base, path), s.root)
  if (error) toast(ctx, `diff: ${error.message}`, "error")
}

async function suppressSelected(ctx: Ctx): Promise<void> {
  const row = selectedRow(ctx.store.get(), ctx.view)
  if (!row) return
  const path = absPath(ctx, row.at)
  try {
    // A clone location row suppresses that copy, so the engine sees its own `at`.
    const r = suppressEdit({ ...row.finding, at: row.at }, path, readFileSync(path, "utf8"))
    if (!r.ok) return toast(ctx, `suppress: ${r.reason}`, "error")
    writeSuppression(r.edit)
    update(ctx, (v) => ({ ...v, suppressed: [...v.suppressed, r.edit] }))
    toast(ctx, `suppressed ${row.at.path}:${r.edit.line}`)
  } catch (e) {
    return toast(ctx, `suppress: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  await runEngine(ctx)
}

async function undoSuppress(ctx: Ctx): Promise<void> {
  const edit = ctx.view.suppressed.at(-1)
  if (!edit) return
  try {
    removeSuppression(edit)
  } catch (e) {
    return toast(ctx, `undo: ${e instanceof Error ? e.message : String(e)}`, "error")
  }
  update(ctx, (v) => ({ ...v, suppressed: v.suppressed.slice(0, -1) }))
  toast(ctx, `removed suppression at ${relative(ctx.store.get().root, edit.path)}:${edit.line}`)
  await runEngine(ctx)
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
  // A change saved during a run would be dropped (rerun skips while one runs):
  // remember it and run once more when the current run ends.
  let queued = false
  const onChange = async () => {
    if (queued) return
    queued = true
    while (ctx.store.get().run.state === "running") {
      await new Promise<void>((done) => {
        const off = ctx.store.subscribe(() => (off(), done()))
      })
    }
    queued = false
    await runEngine(ctx)
  }
  watchers.set(ctx.store, watchTree(ctx.store.get().root, () => void onChange()))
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
 * Returns the function that stops following.
 */
export function followFocus(ctx: Ctx): () => void {
  let last = ctx.store.get().focus
  return ctx.store.subscribe((s) => {
    if (s.focus === last) return
    last = s.focus
    if (s.focus === undefined) return
    const before = ctx.view.beforeFocus ?? placeOf(ctx.view)
    if (reveal(ctx, s.focus)) update(ctx, (v) => ({ ...v, beforeFocus: before }))
  })
}

function closeMenu(ctx: Ctx): void {
  update(ctx, (v) => ({ ...v, overlay: undefined }))
}

function setFilter(ctx: Ctx, text: string, editing: boolean): void {
  update(ctx, (v) => ({ ...v, filter: { text, editing } }))
  clampCursor(ctx)
}

const N: readonly Mode[] = ["normal"]
const inAudit = (ctx: Ctx) => ctx.store.get().result?.audit !== undefined
const notRunning = (ctx: Ctx) => ctx.store.get().run.state !== "running"

export const commands: readonly Command[] = [
  // Panels
  { id: "panel.next", keys: ["tab"], label: "next panel", group: "Panels", modes: N, enabled: always, run: (c) => stepPanel(c, 1) },
  { id: "panel.previous", keys: ["shift+tab"], label: "previous panel", group: "Panels", modes: N, enabled: always, run: (c) => stepPanel(c, -1) },
  { id: "panel.dead-code", keys: ["1"], label: "Dead Code", group: "Panels", modes: N, enabled: always, run: (c) => focusPanel(c, "dead-code") },
  { id: "panel.dupes", keys: ["2"], label: "Dupes", group: "Panels", modes: N, enabled: always, run: (c) => focusPanel(c, "dupes") },
  { id: "panel.health", keys: ["3"], label: "Health", group: "Panels", modes: N, enabled: always, run: (c) => focusPanel(c, "health") },
  { id: "group.next", keys: ["l", "right", "J"], label: "next group", group: "Panels", modes: N, enabled: always, run: (c) => stepGroup(c, 1) },
  { id: "group.previous", keys: ["h", "left", "K"], label: "previous group", group: "Panels", modes: N, enabled: always, run: (c) => stepGroup(c, -1) },

  // Move
  { id: "cursor.down", keys: ["j", "down"], label: "down", group: "Move", modes: N, enabled: always, run: (c) => moveBy(c, 1) },
  { id: "cursor.up", keys: ["k", "up"], label: "up", group: "Move", modes: N, enabled: always, run: (c) => moveBy(c, -1) },
  { id: "cursor.half-page-down", keys: ["ctrl+d"], label: "half page down", group: "Move", modes: N, enabled: always, run: (c) => moveBy(c, halfPage(c)) },
  { id: "cursor.half-page-up", keys: ["ctrl+u"], label: "half page up", group: "Move", modes: N, enabled: always, run: (c) => moveBy(c, -halfPage(c)) },
  { id: "cursor.first", keys: ["g"], label: "first", group: "Move", modes: N, enabled: always, run: (c) => moveTo(c, 0) },
  { id: "cursor.last", keys: ["G"], label: "last", group: "Move", modes: N, enabled: always, run: (c) => moveTo(c, Infinity) },
  { id: "preview.down", keys: ["]"], label: "scroll preview down", group: "Move", modes: N, enabled: hasSelection, run: (c) => scrollPreview(c, PREVIEW_STEP) },
  { id: "preview.up", keys: ["["], label: "scroll preview up", group: "Move", modes: N, enabled: hasSelection, run: (c) => scrollPreview(c, -PREVIEW_STEP) },

  // Finding
  { id: "finding.open", keys: ["enter"], label: "open", group: "Finding", modes: N, footer: 1, enabled: hasSelection, run: openSelected },
  {
    id: "clone.fold",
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
    keys: ["c"],
    label: (c) => (comparing(c) ? "show code" : "compare copies"),
    group: "Finding",
    modes: N,
    enabled: (c) => selectedClone(c) !== undefined,
    run: toggleCompare,
  },
  { id: "compare.next", keys: ["."], label: "next pair of copies", group: "Finding", modes: N, enabled: (c) => comparing(c) && (selectedClone(c)?.instances.length ?? 0) > 2, run: (c) => stepPair(c, 1) },
  { id: "compare.previous", keys: [","], label: "previous pair of copies", group: "Finding", modes: N, enabled: (c) => comparing(c) && (selectedClone(c)?.instances.length ?? 0) > 2, run: (c) => stepPair(c, -1) },
  { id: "menu.open", keys: ["a"], label: "actions", group: "Finding", modes: N, footer: 3, enabled: hasSelection, run: (c) => update(c, (v) => ({ ...v, overlay: "menu" })) },
  { id: "finding.suppress", keys: ["s"], label: "suppress", group: "Finding", modes: N, enabled: hasSelection, run: suppressSelected },
  { id: "focus.back", keys: ["b"], label: "back to my place", group: "Move", modes: N, footer: 0, enabled: (c) => c.view.beforeFocus !== undefined, run: goBack },
  { id: "note.next", keys: ["] n"], label: "next note", group: "Move", modes: N, enabled: hasNotes, run: (c) => jumpNote(c, 1) },
  { id: "note.previous", keys: ["[ n"], label: "previous note", group: "Move", modes: N, enabled: hasNotes, run: (c) => jumpNote(c, -1) },
  { id: "notes.toggle", keys: ["n"], label: (c) => (c.view.agentNotesShown ? "hide agent notes" : "show agent notes"), group: "View", modes: N, enabled: always, run: (c) => update(c, (v) => ({ ...v, agentNotesShown: !v.agentNotesShown })) },
  { id: "suppress.undo", keys: ["u"], label: "undo suppress", group: "Finding", modes: N, enabled: (c) => c.view.suppressed.length > 0, run: undoSuppress },
  { id: "finding.copy", keys: ["y"], label: "copy path:line", group: "Finding", modes: N, enabled: hasSelection, run: copySelected },
  {
    id: "finding.delegate",
    keys: ["p"],
    label: "fix with pi",
    group: "Finding",
    modes: N,
    enabled: (c) => c.delegate !== undefined && hasSelection(c),
    run: (c) => delegateFindings(c, [selectedRow(c.store.get(), c.view)?.finding.id ?? ""].filter(Boolean)),
  },
  {
    id: "list.delegate",
    keys: ["P"],
    label: "fix every listed finding with pi",
    group: "Finding",
    modes: N,
    enabled: (c) => c.delegate !== undefined && hasSelection(c),
    run: (c) => delegateFindings(c, listedIds(c)),
  },
  { id: "finding.diff", keys: ["d"], label: "branch diff of this file", group: "Finding", modes: N, enabled: (c) => inAudit(c) && hasSelection(c), run: diffSelected },
  {
    id: "audit.introduced-only",
    keys: ["i"],
    label: (c) => (c.view.introducedOnly ? "show inherited too" : "introduced only"),
    group: "View",
    modes: N,
    enabled: inAudit,
    run: (c) => (update(c, (v) => ({ ...v, introducedOnly: !v.introducedOnly })), clampCursor(c)),
  },

  // The action menu: its keys only, and any other key closes it (handleKey).
  { id: "menu.suppress", keys: ["s"], label: "suppress", group: "Finding", modes: ["menu"], footer: 1, enabled: always, run: (c) => (closeMenu(c), suppressSelected(c)) },
  { id: "menu.open-editor", keys: ["o", "enter"], label: "open", group: "Finding", modes: ["menu"], footer: 2, enabled: always, run: (c) => (closeMenu(c), openSelected(c)) },
  { id: "menu.copy", keys: ["y"], label: "copy", group: "Finding", modes: ["menu"], footer: 3, enabled: always, run: (c) => (closeMenu(c), copySelected(c)) },
  { id: "menu.close", keys: ["escape"], label: "close", group: "Finding", modes: ["menu"], footer: 4, enabled: always, run: closeMenu },

  // View
  { id: "filter.open", keys: ["/"], label: "filter", group: "View", modes: N, footer: 4, enabled: always, run: (c) => setFilter(c, "", true) },
  { id: "filter.clear", keys: ["escape"], label: "clear filter", group: "View", modes: N, enabled: (c) => c.view.filter.text !== "", run: (c) => setFilter(c, "", false) },
  { id: "filter.keep", keys: ["enter"], label: "keep", group: "View", modes: ["filter"], footer: 1, enabled: always, run: (c) => setFilter(c, c.view.filter.text, false) },
  { id: "filter.cancel", keys: ["escape"], label: "clear", group: "View", modes: ["filter"], footer: 2, enabled: always, run: (c) => setFilter(c, "", false) },
  { id: "filter.erase", keys: ["backspace"], label: "erase", group: "View", modes: ["filter"], enabled: always, run: (c) => setFilter(c, [...c.view.filter.text].slice(0, -1).join(""), true) },
  { id: "watch.toggle", keys: ["w"], label: (c) => (c.view.watching ? "stop watching" : "watch"), group: "View", modes: N, enabled: always, run: (c) => (c.view.watching ? stopWatch(c) : startWatch(c)) },

  // App
  { id: "run.rerun", keys: ["r"], label: "refresh", group: "App", modes: N, footer: 5, enabled: notRunning, run: runEngine },
  { id: "help.open", keys: ["?"], label: "help", group: "App", modes: N, footer: 6, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: "help" })) },
  { id: "help.close", keys: ["?", "escape"], label: "close", group: "App", modes: ["help"], footer: 1, enabled: always, run: (c) => update(c, (v) => ({ ...v, overlay: undefined })) },
  { id: "app.quit", keys: ["q", "ctrl+c"], label: "quit", group: "App", modes: ["normal", "help"], footer: 7, enabled: always, run: (c) => (stopWatch(c), c.app.quit()) },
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

function runCommand(cmd: Command, ctx: Ctx): { handled: boolean; done: Promise<void> } {
  const done = Promise.resolve()
    .then(() => cmd.run(ctx))
    .catch((e: unknown) => toast(ctx, `${cmd.id}: ${e instanceof Error ? e.message : String(e)}`, "error"))
  return { handled: true, done }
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
  const cmd = commandFor(key, ctx)
  const mode = modeOf(ctx.view)
  // A key like ] runs its own command at once and also starts "] n".
  const prefix = sequenceStart(key, ctx)
  if (prefix !== undefined) update(ctx, (v) => ({ ...v, keyPrefix: prefix }))
  if (!cmd) {
    if (prefix !== undefined) return { handled: true, done: Promise.resolve() }
    if (mode === "filter" && isText(key)) {
      setFilter(ctx, ctx.view.filter.text + key.text, true)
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

function entry(cmd: Command, ctx: Ctx): HelpEntry {
  return { id: cmd.id, keys: cmd.keys.map(keyLabel), label: labelOf(cmd, ctx), group: cmd.group }
}

/** What the ? overlay lists: the panel commands that would run now, in table order. */
export function helpEntries(ctx: Ctx): HelpEntry[] {
  const behind: Ctx = { ...ctx, view: { ...ctx.view, overlay: undefined, filter: { ...ctx.view.filter, editing: false } } }
  return tableOf(ctx)
    .filter((c) => c.modes.includes("normal") && c.keys.length > 0 && c.enabled(behind))
    .map((c) => entry(c, behind))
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
