// The app loop: draws the Session and the ViewState, sends keys to ux's
// command table, and redraws when the store changes or something moves.
import { type AppOptions, type Frame, type Key, runApp } from "tui"
import { rerun, type Store } from "../core/store.ts"
import type { Engine, Panel } from "../core/types.ts"
import { loadConfig } from "../config/config.ts"
import { type AppControl, bindCommands, type Command, commands, type Ctx, dispatchKey, followFocus, footerHints, helpEntries, modeOf, toast } from "./commands.ts"
import { planHelp } from "./draw/chrome.ts"
import { hitAt } from "./draw/hit.ts"
import { listRows, TOAST_MS, view } from "./draw/view.ts"
import { createFixedMotion } from "./motion/fixed.ts"
import { createFlash } from "./motion/flash.ts"
import { WAVE_TICK_MS } from "./motion/wave.ts"
import { initialView, PANELS, rowsOf, selectedIndex, selectedRow, type ViewState } from "./state.ts"

export interface AppDeps {
  store: Store
  engine: Engine
  /** Passed to every run, e.g. ["--production"]. */
  args: string[]
  /** The command table after user keybindings; `commands` when absent. */
  commands?: readonly Command[]
  /** Hands findings to a coding agent: the session server's delegate. p and P are off without it. */
  delegate?: Ctx["delegate"]
  /** Wall clock, for elapsed times and toasts; tests pin it. */
  now?: () => number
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
  let current: ViewState = initialView()
  let screen: Screen = { redraw: () => {}, stop: () => {} }
  let handOff: AppControl["handOff"] = async (fn) => fn()
  let frame: Frame | undefined
  let tick: ReturnType<typeof setTimeout> | undefined
  const fixed = createFixedMotion()
  const flash = createFlash()
  let lastFocus = deps.store.get().focus
  const now = deps.now ?? Date.now
  const redraw = () => screen.redraw()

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
    ...(deps.delegate ? { delegate: deps.delegate } : {}),
  }

  const options: AppOptions = {
    view(f) {
      frame = f
      view(f, deps.store.get(), current, {
        scrolling: scrolling(),
        help: helpEntries(ctx),
        footer: footerHints(ctx),
        fixed,
        flash,
        now: now(),
        redraw,
        ...(listColumns !== undefined ? { listColumns } : {}),
      })
      // the wave and the elapsed time move while fallow runs or an agent works, and stop after
      const s = deps.store.get()
      const moving = s.run.state === "running" || s.delegations.some((d) => !d.outcome)
      if (moving && !tick)
        tick = setTimeout(() => {
          tick = undefined
          redraw()
        }, WAVE_TICK_MS)
    },
    keys: (key) => (key.name === "mouse" ? pointer(key) : dispatchKey(key, ctx).handled),
    mouse: true,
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
    if (cmd?.enabled(ctx)) void cmd.run(ctx)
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
      } else if (hit.kind === "preview" && selectedRow(s, current)) {
        ctx.setView({ ...current, previewScroll: current.previewScroll + d })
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
    flash.trigger(findingId)
    toast(ctx, "agent moved focus · b back")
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
        redraw()
      })
      return () => {
        unfollow()
        unsubscribe()
        if (tick) clearTimeout(tick)
        tick = undefined
      }
    },
  }
}

/** Runs the TUI until the user quits, and the first run of the engine. Returns the exit code. */
export async function runVallow(deps: Omit<AppDeps, "commands">): Promise<number> {
  const { config, issues } = loadConfig()
  const bound = bindCommands(commands, config.keybindings)
  const v = vallowApp({ ...deps, commands: bound.commands })
  for (const issue of issues) toast(v.ctx, issue, "error")
  for (const issue of bound.issues) toast(v.ctx, `keybindings.${issue.id}: ${issue.message}`, "error")

  // The editor hand-off stops the app, runs the editor on the terminal, and
  // starts a new app on the same state (docs/v2/PROBES.md).
  let pending: { fn: () => void; resume: () => void } | undefined
  const handOff = (fn: () => void) =>
    new Promise<void>((resume) => {
      pending = { fn, resume }
      handle.stop()
    })

  let handle = runApp(v.options)
  let detach = v.attach(handle, handOff)
  void rerun(deps.store, deps.engine, deps.args)
  for (;;) {
    const code = await handle.done()
    detach()
    const next = pending
    pending = undefined
    if (!next) return code
    next.fn()
    handle = runApp(v.options)
    detach = v.attach(handle, handOff)
    next.resume()
  }
}
