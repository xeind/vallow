// One live Session shared by every client in the process: the TUI, the
// session socket, tests. Clients read with get(), change with dispatch(),
// and redraw or notify on subscribe().
import { createSession, reduce, type SessionAction } from "./session.ts"
import type { Engine, Session } from "./types.ts"

export interface Store {
  get(): Session
  dispatch(a: SessionAction): void
  /** Returns the unsubscribe function. */
  subscribe(listener: (s: Session) => void): () => void
}

export function createStore(root: string, engine: string): Store {
  let state = createSession(root, engine)
  const listeners = new Set<(s: Session) => void>()
  return {
    get: () => state,
    dispatch(a) {
      state = reduce(state, a)
      for (const l of listeners) l(state)
    },
    subscribe(l) {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

/** Resolves once no run is in progress. */
export function runIdle(store: Store): Promise<void> {
  if (store.get().run.state !== "running") return Promise.resolve()
  return new Promise((resolve) => {
    const stop = store.subscribe((s) => {
      if (s.run.state === "running") return
      stop()
      resolve()
    })
  })
}

/** Runs the engine once and records the outcome. A run already in progress is left alone. */
export async function rerun(store: Store, engine: Engine, args: string[]): Promise<void> {
  if (store.get().run.state === "running") return
  store.dispatch({ type: "run-started", at: Date.now() })
  try {
    const result = await engine.run(store.get().root, { args })
    store.dispatch({ type: "run-finished", at: Date.now(), result })
  } catch (e) {
    store.dispatch({ type: "run-failed", at: Date.now(), error: e instanceof Error ? e.message : String(e) })
  }
}
