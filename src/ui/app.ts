// The app loop: draws the Session and the ViewState, sends keys to ux's
// command table, and redraws when the store changes or something moves.
import { type AppOptions, type Frame, runApp } from "tui"
import { rerun, type Store } from "../core/store.ts"
import type { Engine } from "../core/types.ts"
import { loadConfig } from "../config/config.ts"
import { type AppControl, bindCommands, type Command, commands, type Ctx, dispatchKey, followFocus, footerHints, helpEntries, toast } from "./commands.ts"
import { listRows, TOAST_MS, view } from "./draw/view.ts"
import { createFixedMotion } from "./motion/fixed.ts"
import { createFlash } from "./motion/flash.ts"
import { WAVE_TICK_MS } from "./motion/wave.ts"
import { initialView, selectedRow, type ViewState } from "./state.ts"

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
    listRows: () => (frame ? listRows(frame.rect, current.panel) : 10),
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
        help: helpEntries(ctx),
        footer: footerHints(ctx),
        fixed,
        flash,
        now: now(),
        redraw,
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
    keys: (key) => dispatchKey(key, ctx).handled,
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
