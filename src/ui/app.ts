// The app loop: draws the Session and the ViewState, sends keys to ux's
// command table, and redraws when the store changes or something moves.
import { type AppOptions, type Frame, type Key, runApp } from "tui"
import { rerun, type Store } from "../core/store.ts"
import type { Engine, Finding, Note, Panel } from "../core/types.ts"
import type { FixPreview } from "../engines/types.ts"
import type { SessionServer } from "../session/server.ts"
import { loadConfig } from "../config/config.ts"
import { loadState, statePath } from "../config/state.ts"
import {
  type AppControl,
  bindCommands,
  type Command,
  commands,
  type Ctx,
  dispatchKey,
  followFocus,
  footerHints,
  helpEntries,
  hintEntries,
  modeOf,
  paletteEntries,
  runCommand,
  toast,
  typesText,
} from "./commands.ts"
import { planHelp } from "./draw/chrome.ts"
import { loadSource } from "./draw/code.ts"
import type { DetailContext } from "./draw/detail.ts"
import { firstScreen, hasPackageJson } from "./flows/first_minute.ts"
import { startView } from "./flows/remember.ts"
import { hitAt } from "./draw/hit.ts"
import { cloneNames, show } from "./draw/model.ts"
import { goneName } from "./draw/thread.ts"
import { listRows, TOAST_MS, view } from "./draw/view.ts"
import { vallowAgent } from "../session/agent.ts"
import { createMotion, type MotionMode, motionMode } from "./motion/motion.ts"
import { initialView, PANELS, rowsOf, selectedIndex, selectedRow, type ViewState } from "./state.ts"
import { DEFAULT_THEME, loadTheme, themeKind, themeNames } from "./theme/catalog.ts"
import { currentTheme, setTheme } from "./theme/roles.ts"
import { createPaletteWatcher, type PaletteWatcher, probeAtStart, terminalColors } from "./theme/terminal.ts"

export interface AppDeps {
  store: Store
  engine: Engine
  /** Passed to every run, e.g. ["--production"]. */
  args: string[]
  /** The fallow command (--fallow); `fallow` when absent. */
  fallow?: Ctx["fallow"]
  /** The command table after user keybindings; `commands` when absent. */
  commands?: readonly Command[]
  /** Hands findings to a coding agent: the session server's delegate. p and P are off without it. */
  delegate?: Ctx["delegate"]
  /** The user's agent panes and the comments prompt: the session server's agents. A is off without it. */
  agents?: Ctx["agents"]
  /** fallow's fix preview for the menu's "fix with fallow"; off without it. */
  fixPreview?: Ctx["fixPreview"]
  /** Wall clock, for elapsed times and toasts; tests pin it. */
  now?: () => number
  /** The view to start with (ux's startView); initialView() when absent. */
  start?: ViewState
  /** state.json: quit saves the view there and T the theme. Nothing is saved when absent. */
  statePath?: string
  /** look's themes for the T picker; T is off without them. */
  themes?: Ctx["themes"]
  /** "off" shows every animation's end state at once (VALLOW_MOTION=off, `motion` in config). */
  motion?: MotionMode
  /** Re-asks the terminal for its colours on focus and resize, for the `terminal` theme. */
  paletteWatcher?: PaletteWatcher
}

/** What the running terminal app gives the loop; runApp's and createTestApp's handles both fit. */
export interface Screen {
  redraw: () => void
  stop: () => void
}

export interface VallowApp {
  options: AppOptions
  ctx: Ctx
  /** Wires the store and the controls to a started app. Returns the function that unwires them. */
  attach(screen: Screen, handOff: AppControl["handOff"]): () => void
}

export function vallowApp(deps: AppDeps): VallowApp {
  let current: ViewState = deps.start ?? initialView()
  const packageJson = hasPackageJson(deps.store.get().root)
  let size = ""
  let screen: Screen = { redraw: () => {}, stop: () => {} }
  let handOff: AppControl["handOff"] = async (fn) => fn()
  let frame: Frame | undefined
  let lastFocus = deps.store.get().focus
  let seenNotes = new Set(deps.store.get().notes.map((n) => n.id))
  const now = deps.now ?? Date.now
  const redraw = () => screen.redraw()
  // one clock for every animation: it asks for frames only while something moves
  const motion = createMotion({ mode: deps.motion ?? "on", redraw })

  const app: AppControl = {
    quit: () => screen.stop(),
    copy: (text) => frame?.copy(text),
    listRows: () => (frame ? listRows(frame.rect, current.panel, listColumns) : 10),
    helpMaxScroll: () => (frame ? planHelp(frame.rect, helpEntries(ctx)).maxScroll : 0),
    handOff: (fn) => handOff(fn),
  }
  const ctx: Ctx = {
    store: deps.store,
    get view() {
      return current
    },
    setView(v) {
      const t = v.toasts.at(-1)
      // a new toast needs one more frame when it expires
      if (t && t !== current.toasts.at(-1)) setTimeout(redraw, TOAST_MS[t.tone] + 20).unref()
      current = v
      redraw()
    },
    engine: deps.engine,
    app,
    args: deps.args,
    commands: deps.commands ?? commands,
    ...(deps.fallow ? { fallow: deps.fallow } : {}),
    ...(deps.delegate ? { delegate: deps.delegate } : {}),
    ...(deps.agents ? { agents: deps.agents } : {}),
    ...(deps.fixPreview ? { fixPreview: deps.fixPreview } : {}),
    ...(deps.themes ? { themes: deps.themes } : {}),
    ...(deps.statePath ? { statePath: deps.statePath } : {}),
  }

  /** ux's empty or error state, with the user's own keys for its next steps. */
  function first(): DetailContext["first"] {
    const screen = firstScreen(deps.store.get(), packageJson)
    if (!screen) return undefined
    const help = helpEntries(ctx)
    const next = screen.next.flatMap((id) => {
      const e = help.find((h) => h.id === id)
      return e?.keys[0] ? [{ keys: e.keys[0], label: e.label }] : []
    })
    return { screen, next }
  }

  const options: AppOptions = {
    view(f) {
      frame = f
      // a resize may come from a new terminal profile: ask for its colours again
      const rectKey = `${f.rect.columns}x${f.rect.rows}`
      if (size && rectKey !== size) deps.paletteWatcher?.reprobe()
      size = rectKey
      const fs = first()
      view(f, deps.store.get(), current, {
        ...(current.firstRunHint ? { hint: hintEntries(ctx) } : {}),
        ...(current.overlay === "palette" ? { palette: paletteEntries(ctx) } : {}),
        ...(current.overlay === "menu" ? { menu: footerHints(ctx) } : {}),
        ...(current.overlay === "themes" && ctx.themes
          ? { themes: ctx.themes.names().map((name) => ({ name, ...kindOf(name) })), ...(ctx.themes.pinned ? { themePinned: ctx.themes.pinned } : {}) }
          : {}),
        ...(fs ? { first: fs } : {}),
        scrolling: scrolling(),
        help: helpEntries(ctx),
        footer: footerHints(ctx),
        motion,
        now: now(),
        redraw,
        ...(listColumns !== undefined ? { listColumns } : {}),
      })
    },
    keys: (key) => {
      if (key.name === "reply") return deps.paletteWatcher?.take(key.text) ?? false
      return key.name === "mouse" ? pointer(key) : dispatchKey(key, ctx).handled
    },
    mouse: true,
    onFocusChange: (on) => {
      if (on) deps.paletteWatcher?.reprobe()
    },
  }

  // ── scrollbars ────────────────────────────────────────────────────────
  // A scrollbar shows while its list or preview moves and SCROLLBAR_MS after.
  const SCROLLBAR_MS = 2000
  const moved: { preview: number; panels: Partial<Record<Panel, number>> } = { preview: -Infinity, panels: {} }
  let seen = { preview: current.previewScroll, panels: current.panels }
  let barTimer: ReturnType<typeof setTimeout> | undefined
  function scrolling(): { preview: boolean; panels: Partial<Record<Panel, boolean>> } {
    const t = now()
    if (current.previewScroll !== seen.preview) moved.preview = t
    for (const p of PANELS) {
      const a = current.panels[p]
      const b = seen.panels[p]
      if (a.cursor !== b.cursor || a.offset !== b.offset) moved.panels[p] = t
    }
    seen = { preview: current.previewScroll, panels: current.panels }
    const live = (at: number | undefined) => at !== undefined && t - at < SCROLLBAR_MS
    const out = { preview: live(moved.preview), panels: Object.fromEntries(PANELS.map((p) => [p, live(moved.panels[p])])) }
    // one more frame when the last bar is due to hide
    const last = Math.max(moved.preview, ...PANELS.map((p) => moved.panels[p] ?? -Infinity))
    if (barTimer) clearTimeout(barTimer)
    barTimer = t - last < SCROLLBAR_MS ? setTimeout(redraw, SCROLLBAR_MS - (t - last) + 20) : undefined
    barTimer?.unref()
    return out
  }

  // ── the mouse ─────────────────────────────────────────────────────────
  // Clicks and the wheel act through the same ViewState fields and commands
  // as the keys; the panels' width after a divider drag is the app's own.
  let listColumns: number | undefined
  let dragging = false
  const WHEEL_ROWS = 3

  function run(id: string): void {
    const cmd = (ctx.commands ?? commands).find((c) => c.id === id)
    if (cmd?.enabled(ctx)) runCommand(cmd, ctx)
  }

  /** Moves a panel's cursor to `index`, scrolling its list only as far as needed. */
  function select(panel: Panel, index: number): void {
    const s = deps.store.get()
    const n = rowsOf(s, { ...current, panel }, panel).length
    if (n === 0) return
    const cursor = Math.max(0, Math.min(index, n - 1))
    const page = frame ? listRows(frame.rect, panel, listColumns) : 10
    const cur = current.panels[panel]
    const offset = Math.min(Math.max(cur.offset, cursor - page + 1), cursor)
    ctx.setView({ ...current, panels: { ...current.panels, [panel]: { ...cur, cursor, offset } }, previewScroll: 0 })
  }

  const FOCUS: Record<Panel, string> = { "dead-code": "panel.dead-code", dupes: "panel.dupes", health: "panel.health" }

  function pointer(key: Key): boolean {
    const m = key.mouse
    if (!m || !frame) return false
    if (dragging) {
      if (m.action === "drag" || m.action === "move") {
        listColumns = Math.max(1, m.x)
        redraw()
      } else if (m.action === "release") dragging = false
      return true
    }
    // overlays and the filter take keys first; the mouse leaves them alone
    if (modeOf(current) !== "normal") return false
    const s = deps.store.get()
    const hit = hitAt(frame.rect, s, current, m.x, m.y, listColumns)
    if (m.action === "scroll-up" || m.action === "scroll-down") {
      const d = m.action === "scroll-up" ? -WHEEL_ROWS : WHEEL_ROWS
      if (hit.kind === "row" || hit.kind === "panel" || hit.kind === "tab") {
        const p = hit.panel
        select(p, selectedIndex(s, { ...current, panel: p }, p) + d)
      } else if (hit.kind === "preview") {
        // the same bounds as the keys: the file's first line to its last
        const row = selectedRow(s, current)
        if (row) {
          const base = Math.max(row.at.line, 1)
          const total = loadSource(s.root, row.at.path)?.lines.length ?? Infinity
          const previewScroll = Math.max(1 - base, Math.min(current.previewScroll + d, total - base))
          if (previewScroll !== current.previewScroll) ctx.setView({ ...current, previewScroll })
        }
      }
      return true
    }
    if (m.action !== "press" || m.button !== "left") return hit.kind !== "none"
    switch (hit.kind) {
      case "divider":
        dragging = true
        return true
      case "tab":
      case "panel":
        if (hit.panel !== current.panel) run(FOCUS[hit.panel])
        return true
      case "row":
        // a click selects; a click on the selected row opens it
        if (hit.panel === current.panel && hit.index === selectedIndex(s, current)) run("finding.open")
        else {
          if (hit.panel !== current.panel) run(FOCUS[hit.panel])
          select(hit.panel, hit.index)
        }
        return true
      default:
        return false
    }
  }

  // ux's followFocus moves the selection when focus is set from outside (an
  // agent, `vallow session navigate`); this says so, after it has moved.
  function announce(findingId: string): void {
    if (selectedRow(deps.store.get(), current)?.finding.id !== findingId) return
    motion.flash.trigger(findingId)
    toast(ctx, "agent moved focus · b back")
  }

  // an agent answering the user's comments: say where, and how to get there
  function announceReplies(added: readonly Note[]): void {
    const replies = added.filter((n) => n.author === "agent" && n.replyTo !== undefined)
    if (replies.length === 0 || !current.agentNotesShown) return
    const s = deps.store.get()
    const ids = [...new Set(replies.map((n) => n.findingId))]
    const live = new Set(s.result?.findings.map((x) => x.id) ?? [])
    const f = s.result?.findings.find((x) => x.id === ids[0])
    const one = f ? show({ finding: f, at: f.at, depth: 0 }, cloneNames(s)).title : goneName(s, current, ids[0] ?? "")
    const where = ids.length > 1 ? `${ids.length} findings` : one
    // ]n walks notes in the list; a reply on a finding that left it has no row to go to
    const next = ids.some((id) => live.has(id)) ? " · ]n" : ""
    // one named agent says its name; several, or none named, say "agent"
    const names = new Set(replies.map((n) => n.agentName ?? "agent"))
    const who = names.size === 1 ? [...names][0] : "agent"
    toast(ctx, `${who} replied on ${where}${next}`)
  }

  return {
    options,
    ctx,
    attach(s, h) {
      screen = s
      handOff = h
      // subscribed first, so the view has moved before announce reads it
      const unfollow = followFocus(ctx)
      const unsubscribe = deps.store.subscribe((s) => {
        if (s.focus !== lastFocus) {
          lastFocus = s.focus
          if (s.focus) announce(s.focus)
        }
        if (s.notes.some((n) => !seenNotes.has(n.id))) {
          announceReplies(s.notes.filter((n) => !seenNotes.has(n.id)))
          seenNotes = new Set(s.notes.map((n) => n.id))
        }
        redraw()
      })
      return () => {
        unfollow()
        unsubscribe()
        motion.dispose()
      }
    },
  }
}

/** The note beside a theme in the T picker. */
function kindOf(name: string): { kind?: string } {
  const k = name === "terminal" ? "your terminal" : themeKind(name)
  return k ? { kind: k } : {}
}

/**
 * The T picker's themes: `terminal` first (once the terminal has said its
 * colours), then dark, then light. A quick run of j presses loads themes
 * out of order, so only the last one asked for is applied. `current` is
 * that last name even while it loads, so enter keeps what the user picked.
 */
export function themeControl(redraw: () => void, pinned?: string): NonNullable<Ctx["themes"]> {
  const rank = (n: string) => (n === "terminal" ? 0 : themeKind(n) === "light" ? 2 : 1)
  const ordered = [...themeNames].sort((a, b) => rank(a) - rank(b))
  let asked = 0
  let wanted: string | undefined
  return {
    ...(pinned ? { pinned } : {}),
    names: () => ordered.filter((n) => n !== "terminal" || terminalColors() !== undefined),
    current: () => wanted ?? currentTheme().name,
    set(name) {
      const n = ++asked
      wanted = name
      void loadTheme(name).then((t) => {
        if (n !== asked) return
        wanted = undefined
        if (!t) return
        setTheme(t)
        redraw()
      })
    },
  }
}

/** What main.ts gives the TUI; everything else comes from config, state and the terminal. */
export type VallowDeps = Omit<AppDeps, "commands" | "start" | "statePath" | "themes" | "paletteWatcher" | "motion">

/** What the session server and the fallow engine give the TUI's commands: p/P, A, and the menu's fix. */
export interface Wiring {
  server: Pick<SessionServer, "delegate" | "agents">
  /** fallow's fix preview on the project; absent when Vallow reads a saved report. */
  fixPreview?: (root: string, opts: { findings: readonly Finding[] }) => Promise<FixPreview>
  root: string
}

export function wiredDeps(w: Wiring): Pick<AppDeps, "delegate" | "agents" | "fixPreview"> {
  const { server, fixPreview } = w
  return {
    delegate: (ids) => server.delegate(ids),
    // the server builds the prompt with its own session id
    agents: { list: () => server.agents.list(), send: (block, prompt) => server.agents.send(block, prompt), prompt: () => server.agents.prompt() },
    ...(fixPreview ? { fixPreview: (findings: readonly Finding[]) => fixPreview(w.root, { findings }) } : {}),
  }
}

/** Everything runVallow does before the terminal is taken: config, theme, the start view, the ctx. */
export async function prepareVallow(deps: VallowDeps) {
  const { config, issues } = loadConfig(undefined, { themes: themeNames })
  const bound = bindCommands(commands, config.keybindings)
  const path = statePath()
  // the terminal is asked before tui owns it; `terminal` needs its answer
  await probeAtStart()
  const themeName = config.theme ?? loadState(path).theme ?? DEFAULT_THEME
  const theme = await loadTheme(themeName)
  if (theme) setTheme(theme)
  const screen = { redraw: () => {} }
  const redraw = () => screen.redraw()
  const paletteWatcher = createPaletteWatcher({ write: (s) => process.stdout.write(s), changed: redraw })
  const v = vallowApp({
    ...deps,
    commands: bound.commands,
    start: startView(deps.store.get().root, path),
    statePath: path,
    themes: themeControl(() => redraw(), config.theme),
    paletteWatcher,
    motion: motionMode(process.env, config.motion),
  })
  for (const issue of issues) toast(v.ctx, issue, "error")
  for (const issue of bound.issues) toast(v.ctx, `keybindings.${issue.id}: ${issue.message}`, "error")
  if (!theme) toast(v.ctx, `theme ${themeName} is not available; using ${DEFAULT_THEME}`, "error")
  return { v, bound, paletteWatcher, screen }
}

/** Runs the TUI until the user quits, and the first run of the engine. Returns the exit code. */
export async function runVallow(deps: VallowDeps): Promise<number> {
  const { v, bound, paletteWatcher, screen } = await prepareVallow(deps)

  // The editor hand-off stops the app, runs the editor on the terminal, and
  // starts a new app on the same state (docs/v2/PROBES.md).
  let pending: { fn: () => void; resume: () => void } | undefined
  const handOff = (fn: () => void) =>
    new Promise<void>((resume) => {
      pending = { fn, resume }
      handle.stop()
    })

  // one agent server for the whole run, so `vallow mcp` keeps reaching it across editor hand-offs
  const options = { ...v.options, agent: vallowAgent(bound.commands, () => typesText(modeOf(v.ctx.view))) }
  let handle = runApp(options)
  screen.redraw = () => handle.redraw()
  let detach = v.attach(handle, handOff)
  void rerun(deps.store, deps.engine, deps.args)
  for (;;) {
    const code = await handle.done()
    detach()
    const next = pending
    pending = undefined
    if (!next) {
      paletteWatcher.stop()
      return code
    }
    next.fn()
    handle = runApp(options)
    detach = v.attach(handle, handOff)
    next.resume()
  }
}
